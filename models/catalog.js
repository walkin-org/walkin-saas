import { connectDatabase } from '../config/database.js';
import { legacyPhotoReader } from '../config/photos.js';
import { migrateUsers, migrateAccess } from './users.js';
import { migratePostgres } from '../database/postgresql/migrate.mjs';

export const storefrontFields = 'id,name,market,landmark,created,mime,owner,owner_user_id,archived,road_id,road_side,offset_m,frontage_m,coalesce(left(md5(photo_key),8),octet_length(photo_bytes)::text) AS photo_version';

// Search text exactly as indexed by storefront_search; keep the two in step.
const searchText = "lower(name || ' ' || market || ' ' || landmark)";
const orders = {
  newest: ['created','DESC','<'], oldest: ['created','ASC','>'], name: ['lower(name)','ASC','>'],
};
const filters = { all: '', photo: " AND mime=''", unmapped: ' AND road_id IS NULL' };
export const listOptions = { sorts: Object.keys(orders), filters: Object.keys(filters) };

// A cursor holds the sort value and ID of the last row shown, so the next page starts right
// after it at the same cost however far the reader has scrolled.
const encodeCursor = row => Buffer.from(JSON.stringify([row.sort_value,row.id])).toString('base64url');
export function decodeCursor(value) {
  if (typeof value !== 'string' || value.length > 1500) return null;
  try {
    const parts = JSON.parse(Buffer.from(value,'base64url').toString('utf8'));
    return Array.isArray(parts) && parts.length === 2 && parts.every(part => typeof part === 'string' && !part.includes('\0')) ? parts : null;
  } catch { return null; }
}

export function storefrontQueries(run) {
  const owned = (owner,args) => {
    if (!owner) return '';
    args.push(owner);
    return ' AND owner_user_id=$'+args.length;
  };
  return {
    // One page of visible storefronts. after is a decoded cursor and takes precedence over offset.
    async page({ owner = null, query = '', filter = 'all', sort = 'newest', limit, after = null, offset = 0 }) {
      const [value,direction,beyond] = orders[sort];
      const args = [];
      let sql = 'SELECT '+storefrontFields+','+value+' AS sort_value FROM storefronts WHERE archived=0'+filters[filter]+owned(owner,args);
      if (query) {
        args.push('%' + query.toLowerCase().replace(/[!%_]/g, '!$&') + '%');
        sql += ' AND '+searchText+' LIKE $'+args.length+" ESCAPE '!'";
      }
      if (after) {
        args.push(...after);
        sql += ' AND ('+value+',id)'+beyond+'($'+(args.length-1)+',$'+args.length+')';
      }
      args.push(limit+1);
      sql += ' ORDER BY '+value+' '+direction+',id '+direction+' LIMIT $'+args.length;
      if (!after && offset) { args.push(offset); sql += ' OFFSET $'+args.length; }
      const rows = await run(sql,args);
      const items = rows.slice(0,limit);
      return {
        nextCursor: rows.length > limit ? encodeCursor(items.at(-1)) : null,
        items: items.map(({ sort_value:_value,...row }) => row),
      };
    },
    async counts(owner = null) {
      const args = [];
      return (await run(`SELECT count(*)::integer AS "all",(count(*) FILTER (WHERE mime=''))::integer AS photo,
        (count(*) FILTER (WHERE road_id IS NULL))::integer AS unmapped FROM storefronts WHERE archived=0`+owned(owner,args),args))[0];
    },
    onRoad(road, owner = null) {
      const args = [road];
      return run('SELECT '+storefrontFields+' FROM storefronts WHERE archived=0 AND road_id=$1'+owned(owner,args)+' ORDER BY offset_m,id LIMIT 1000',args);
    },
  };
}

const schema = `CREATE TABLE IF NOT EXISTS storefronts (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, market TEXT NOT NULL,
  landmark TEXT NOT NULL, created TEXT NOT NULL, mime TEXT NOT NULL
)`;

// All schema changes live here so production can run them with an owner role (npm run db:migrate)
// and start the server with a role that has no DDL rights (DB_AUTO_MIGRATE=false).
export async function migrateCatalog({ run, addColumn, migrate, pool }) {
  const client = await pool.connect();
  try { await migratePostgres(client); } finally { client.release(); }
  await run(schema, []);
  await run(`CREATE TABLE IF NOT EXISTS market_roads (
    id TEXT PRIMARY KEY, market TEXT NOT NULL, area_type TEXT NOT NULL CHECK(area_type IN ('business_market','shopping_area')),
    name TEXT NOT NULL, start_label TEXT NOT NULL, end_label TEXT NOT NULL, length_m DOUBLE PRECISION NOT NULL CHECK(length_m>0),
    UNIQUE(market,name)
  )`, []);
  await addColumn('storefronts','road_id','TEXT REFERENCES market_roads(id)');
  await addColumn('storefronts','road_side',"TEXT CHECK(road_side IN ('left','right'))");
  await addColumn('storefronts','offset_m','DOUBLE PRECISION CHECK(offset_m>=0)');
  await addColumn('storefronts','frontage_m','DOUBLE PRECISION CHECK(frontage_m>0)');
  await addColumn('storefronts','owner','TEXT');
  await addColumn('storefronts','archived','INTEGER NOT NULL DEFAULT 0');
  await run('CREATE INDEX IF NOT EXISTS storefront_map ON storefronts(road_id,archived,road_side,offset_m,id)',[]);
  await migrate(migrateUsers);
  await migrate(migrateAccess);
  await addColumn('storefronts','photo_bytes','BYTEA');
  // Object key of a photo held in the private S3 bucket (STOREFRONT_PHOTO_BUCKET) instead of photo_bytes.
  await addColumn('storefronts','photo_key','TEXT');
  await run('CREATE INDEX IF NOT EXISTS mobile_sessions_expiry ON mobile_sessions(expires)', []);
  await run('CREATE INDEX IF NOT EXISTS storefront_feed ON storefronts(archived,created,id)', []);
  await run('CREATE INDEX IF NOT EXISTS storefront_names ON storefronts(lower(name),id) WHERE archived=0', []);
  // Text search needs the pg_trgm extension. Search still works without it, only slower.
  if ((await run("SELECT 1 FROM pg_available_extensions WHERE name='pg_trgm'", [])).length) {
    await run('CREATE EXTENSION IF NOT EXISTS pg_trgm', []);
    const [{ existing }] = await run("SELECT to_regclass('storefront_search') AS existing", []);
    if (!existing) {
      await run('CREATE INDEX storefront_search ON storefronts USING gin ('+searchText+' gin_trgm_ops) WHERE archived=0', []);
      // Without statistics on the text itself PostgreSQL overestimates matches for short words
      // and reads every row instead of using the index.
      await run('CREATE STATISTICS IF NOT EXISTS storefront_search_text ON ('+searchText+') FROM storefronts', []);
      await run('ALTER STATISTICS storefront_search_text SET STATISTICS 500', []);
      await run('ANALYZE storefronts', []);
    }
  }
  // Copy older media one object at a time. Committed rows are skipped on retry.
  const legacy = await run("SELECT id FROM storefronts WHERE mime <> '' AND photo_bytes IS NULL AND photo_key IS NULL", []);
  if (legacy.length) {
    const readPhoto = legacyPhotoReader();
    for (const {id} of legacy) {
      const bytes = await readPhoto(id);
      await run('UPDATE storefronts SET photo_bytes=$1 WHERE id=$2 AND photo_bytes IS NULL',[bytes,id]);
    }
  }
}

export async function openCatalog() {
  const db = await connectDatabase();
  const { run, transaction } = db;
  if (process.env.DB_AUTO_MIGRATE !== 'false') await migrateCatalog(db);
  return {
    run,
    transaction,
    ...storefrontQueries(run),
    get: async id => (await run('SELECT '+storefrontFields+' FROM storefronts WHERE id=$1 AND archived=0',[id]))[0],
    photo: async id => (await run('SELECT mime,photo_bytes,photo_key FROM storefronts WHERE id=$1 AND archived=0 AND (photo_bytes IS NOT NULL OR photo_key IS NOT NULL)',[id]))[0],
    // A photo is stored either inline (bytes) or as an S3 object key, never both.
    add: ({ id,name,market,landmark,created,mime,owner,road_id,road_side,offset_m,frontage_m,owner_user_id },bytes,key = null) =>
      run('INSERT INTO storefronts (id,name,market,landmark,created,mime,owner,photo_bytes,road_id,road_side,offset_m,frontage_m,owner_user_id,photo_key) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
        [id,name,market,landmark,created,mime,owner,bytes,road_id,road_side,offset_m,frontage_m,owner_user_id,key])
  };
}

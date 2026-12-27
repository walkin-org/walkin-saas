// Storefront paging, filters and search on a throwaway in-memory database, plus the database
// pool's behavior when the server drops an idle connection.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { decodeCursor, migrateCatalog, storefrontQueries } from '../models/catalog.js';
import { storefrontController } from '../controllers/storefront.js';

async function catalog(extensions) {
  const engine = new PGlite(extensions ? { extensions } : {});
  const query = (sql,values) => values ? engine.query(sql,values) : engine.exec(sql).then(results => results.at(-1));
  const run = async (sql,values = []) => (await query(sql,values)).rows;
  const migrate = () => migrateCatalog({ run, addColumn: (table,column,type) => query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${type}`),
    migrate: work => work(run), pool: { connect: async () => ({ query, release() {} }) } });
  await migrate();
  return { engine, run, migrate, ...storefrontQueries(run) };
}

test('pages cover every storefront once, in every order, while new ones arrive', async t => {
  const db = await catalog({ pg_trgm });
  t.after(() => db.engine.close());
  await db.run("INSERT INTO users(id,email,role,hash) VALUES ('u1','one@example.test','collector','x'),('u2','two@example.test','collector','x')");
  // Many equal dates and names, so the ID has to break ties.
  await db.run(`INSERT INTO storefronts(id,name,market,landmark,created,mime,owner_user_id,archived,photo_key)
    SELECT 's'||g,'Shop '||(g%7),'Market '||(g%3),'Near 50%',to_char(date '2026-01-01'+(g%5),'YYYY-MM-DD'),CASE WHEN g%4=0 THEN '' ELSE 'image/png' END,'u'||(g%2+1),(g%10=0)::int,'storefronts/fixture'
    FROM generate_series(1,60) g`);
  for (const sort of ['newest','oldest','name']) {
    const seen = [];
    let after = null;
    do {
      const page = await db.page({ sort, limit: 7, after });
      seen.push(...page.items.map(row => row.id));
      assert.ok(!('sort_value' in (page.items[0] ?? {})));
      if (!after && sort === 'newest') await db.run("INSERT INTO storefronts(id,name,market,landmark,created,mime) VALUES ('late','Late','M','','2027-01-01','')");
      after = page.nextCursor && decodeCursor(page.nextCursor);
    } while (after);
    const expected = sort === 'newest' ? 54 : 55;
    assert.equal(seen.length,expected,sort);
    assert.equal(new Set(seen).size,expected,sort);
  }
  await db.run("DELETE FROM storefronts WHERE id='late'");
  assert.deepEqual(await db.counts(),{ all: 54, photo: 12, unmapped: 54 });
  assert.equal((await db.counts('u1')).all + (await db.counts('u2')).all,54);
  assert.ok((await db.page({ owner: 'u1', limit: 100 })).items.every(row => row.owner_user_id === 'u1'));
  assert.equal((await db.page({ filter: 'photo', limit: 100 })).items.length,12);
  // Search is case-insensitive and treats wildcard characters as plain text.
  assert.equal((await db.page({ query: 'MARKET 1', limit: 100 })).items.length,18);
  assert.equal((await db.page({ query: '50%', limit: 100 })).items.length,54);
  assert.equal((await db.page({ query: 'S_op', limit: 100 })).items.length,0);
  // The table is tiny, so take away the alternatives to see that the search text matches the index.
  await db.run('SET enable_seqscan=off');
  await db.run('DROP INDEX storefront_names,storefront_feed,storefront_owner_feed,storefront_map');
  const plan = (await db.run("EXPLAIN SELECT id FROM storefronts WHERE archived=0 AND lower(name || ' ' || market || ' ' || landmark) LIKE '%market 1%' ESCAPE '!'")).map(row => row['QUERY PLAN']).join();
  assert.match(plan,/storefront_search/);
  await db.migrate();
});

test('migration and search work where pg_trgm is not available', async t => {
  const db = await catalog();
  t.after(() => db.engine.close());
  await db.run("INSERT INTO storefronts(id,name,market,landmark,created,mime) VALUES ('a','Tea','M','','2026','')");
  assert.equal((await db.page({ query: 'tea', limit: 5 })).items.length,1);
});

test('the staff list rejects bad paging input and keeps collectors to their own records', async () => {
  const asked = [];
  const { list } = storefrontController({
    page: async options => { asked.push(options); return { items: [], nextCursor: null }; },
    counts: async owner => { asked.push({ counts: owner }); return { all: 0, photo: 0, unmapped: 0 }; },
    onRoad: async (road,owner) => { asked.push({ road, owner }); return []; },
  });
  const call = async query => {
    const res = { code: 200, status(code) { res.code = code; return res; }, json(body) { res.body = body; return res; } };
    await list({ query, user: { id: 'u1', role: 'collector' } },res);
    return res;
  };
  for (const query of [{ limit: '0' },{ limit: '101' },{ limit: ['5'] },{ sort: 'constructor' },{ filter: '1=1' },{ cursor: 'nonsense' },{ cursor: ['a'] },{ road: ['a'] },{ q: ['a'] }]) {
    assert.equal((await call(query)).code,400,JSON.stringify(query));
  }
  assert.equal(asked.length,0);
  assert.ok((await call({})).body.counts);
  await call({ road: 'r1' });
  assert.deepEqual([asked[0].owner,asked[1],asked[2]],['u1',{ counts: 'u1' },{ road: 'r1', owner: 'u1' }]);
});

test('the server survives the database dropping connections', async t => {
  // Just enough of the PostgreSQL protocol to sign in, then hang up.
  const server = net.createServer(socket => {
    socket.on('error',() => {});
    socket.once('data',() => {
      socket.write(Buffer.from([82,0,0,0,8,0,0,0,0,90,0,0,0,5,73]));
      setTimeout(() => socket.destroy(),150);
    });
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => server.close());
  const code = `const { connectDatabase } = await import('./config/database.js');
    const { pool } = await connectDatabase();
    const idle = await pool.connect(), busy = await pool.connect();
    idle.release();
    setTimeout(() => { busy.release(true); process.exit(0); },600);`;
  const child = spawn(process.execPath,['--input-type=module','-e',code],{ cwd: new URL('..',import.meta.url),
    env: { ...process.env, DATABASE_MODE: '', DATABASE_ALLOW_PLAINTEXT: 'true', DATABASE_URL: `postgresql://test:test@127.0.0.1:${server.address().port}/test` } });
  let output = '';
  child.stderr.on('data',chunk => { output += chunk; });
  const [status] = await once(child,'exit');
  assert.equal(status,0,output);
  assert.match(output,/Database connection lost/);
});

// Read-only map of the database for administrators: tables, columns, keys, relationships,
// row counts and sizes. It never returns row contents, so no personal data, password hash
// or token can leak through it.
const schemas = ['public','walkin'];
const countLimit = 100000;
const quote = name => '"' + name.replaceAll('"','""') + '"';

export async function databaseMap(db) {
  const tables = await db.run(`SELECT n.nspname AS schema,c.relname AS name,c.oid::text AS oid,
      has_table_privilege(c.oid,'SELECT') AS readable,pg_total_relation_size(c.oid)::text AS bytes,
      obj_description(c.oid,'pg_class') AS note
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relkind IN ('r','p') AND n.nspname=ANY($1) ORDER BY n.nspname,c.relname`,[schemas]);
  const columns = await db.run(`SELECT a.attrelid::text AS oid,a.attname AS name,format_type(a.atttypid,a.atttypmod) AS type,
      NOT a.attnotnull AS nullable
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE a.attnum>0 AND NOT a.attisdropped AND c.relkind IN ('r','p') AND n.nspname=ANY($1) ORDER BY a.attrelid,a.attnum`,[schemas]);
  const keys = await db.run(`SELECT k.conrelid::text AS oid,k.contype AS kind,k.confrelid::text AS target,
      ARRAY(SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY AS u(num,pos)
        JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=u.num ORDER BY u.pos) AS columns,
      ARRAY(SELECT a.attname::text FROM unnest(k.confkey) WITH ORDINALITY AS u(num,pos)
        JOIN pg_attribute a ON a.attrelid=k.confrelid AND a.attnum=u.num ORDER BY u.pos) AS target_columns
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE k.contype IN ('p','f') AND n.nspname=ANY($1)`,[schemas]);
  const byOid = new Map(tables.map(table => [table.oid,{
    id:table.schema+'.'+table.name,schema:table.schema,name:table.name,note:table.note||'',readable:table.readable,
    bytes:Number(table.bytes),rows:null,capped:false,columns:[],references:[],referencedBy:[]
  }]));
  for (const column of columns) byOid.get(column.oid)?.columns.push({name:column.name,type:column.type,nullable:column.nullable,primary:false,references:null});
  for (const key of keys) {
    const table = byOid.get(key.oid);
    if (!table) continue;
    for (const [index,name] of key.columns.entries()) {
      const column = table.columns.find(item => item.name===name);
      if (!column) continue;
      if (key.kind==='p') column.primary = true;
      else if (byOid.has(key.target)) {
        column.references = byOid.get(key.target).id;
        column.referenceColumn = key.target_columns[index];
      }
    }
    const target = key.kind==='f' && byOid.get(key.target);
    if (target) {
      table.references.push({table:target.id,columns:key.columns,targetColumns:key.target_columns});
      target.referencedBy.push({table:table.id,columns:key.columns,targetColumns:key.target_columns});
    }
  }
  // Counting stops at a ceiling so this page stays cheap however large a table grows.
  for (const table of byOid.values()) {
    if (!table.readable) continue;
    const [{n}] = await db.run('SELECT count(*)::integer AS n FROM (SELECT 1 FROM '+quote(table.schema)+'.'+quote(table.name)+' LIMIT '+(countLimit+1)+') AS sample');
    table.capped = n>countLimit;
    table.rows = Math.min(n,countLimit);
  }
  const list = [...byOid.values()];
  return {
    generatedAt:new Date().toISOString(),countLimit,
    totals:{tables:list.length,rows:list.reduce((sum,table) => sum+(table.rows||0),0),bytes:list.reduce((sum,table) => sum+table.bytes,0),
      relationships:list.reduce((sum,table) => sum+table.references.length,0)},
    tables:list
  };
}

export const databaseController = db => ({
  async map(_req,res) {
    res.set('Cache-Control','no-store').json(await databaseMap(db));
  }
});

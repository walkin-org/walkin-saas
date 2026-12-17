// The administrator database map: structure and counts only, never row contents.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {migratePostgres} from '../database/postgresql/migrate.mjs';
import {databaseMap} from '../controllers/schema.js';

test('database map lists tables, keys, links and counts without exposing any row',async t=>{
  const engine=new PGlite();
  t.after(()=>engine.close());
  await migratePostgres({query:(q,p)=>p?engine.query(q,p):engine.exec(q).then(r=>r.at(-1))});
  const run=async(q,p=[])=>(await engine.query(q,p)).rows;
  await engine.exec(`CREATE TABLE "odd ""name" (id integer PRIMARY KEY, secret text);
    INSERT INTO "odd ""name" VALUES (1,'PRIVATE-VALUE-1'),(2,'PRIVATE-VALUE-2');`);
  const map=await databaseMap({run});
  const table=id=>map.tables.find(item=>item.id===id);

  // Awkward identifiers are quoted, not interpolated.
  assert.equal(table('public.odd "name').rows,2);
  assert.equal(JSON.stringify(map).includes('PRIVATE-VALUE'),false);

  const variants=table('walkin.image_variants');
  assert.deepEqual(variants.columns.filter(column=>column.primary).map(column=>column.name),['capture_id','variant']);
  assert.equal(variants.columns.find(column=>column.name==='capture_id').references,'walkin.captures');
  assert.equal(variants.columns.find(column=>column.name==='byte_size').nullable,false);
  assert.ok(variants.references.some(link=>link.table==='walkin.captures'&&link.columns.join()==='capture_id'));
  assert.ok(table('walkin.captures').referencedBy.some(link=>link.table==='walkin.image_variants'));
  assert.equal(variants.rows,0);
  assert.equal(variants.capped,false);
  assert.ok(variants.bytes>=0);

  assert.equal(map.totals.tables,map.tables.length);
  assert.equal(map.totals.relationships,map.tables.reduce((sum,item)=>sum+item.references.length,0));
  assert.ok(map.totals.tables>30);
  assert.ok(map.tables.every(item=>['public','walkin'].includes(item.schema)));
  // Only structure fields are returned for a column.
  const allowed=['name','nullable','primary','referenceColumn','references','type'];
  for(const item of map.tables)for(const column of item.columns)
    assert.deepEqual(Object.keys(column).filter(key=>!allowed.includes(key)),[],item.id+'.'+column.name);
  // A foreign key names the column it points at, which is structure, not data.
  assert.equal(variants.columns.find(column=>column.name==='capture_id').referenceColumn,'id');
  assert.deepEqual(variants.references.find(link=>link.table==='walkin.captures').targetColumns,['id']);
});

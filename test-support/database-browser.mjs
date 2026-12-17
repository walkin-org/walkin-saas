// Browser check of the administrator Database page against a real local schema. No AWS.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {existsSync,mkdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {buildClient} from '../client-build.js';
import {registerPages} from '../routes/page-loading.js';
import {securityHeaders} from '../middlewares/http.js';
import {migratePostgres} from '../database/postgresql/migrate.mjs';
import {databaseController} from '../controllers/schema.js';

await buildClient();
const engine=new PGlite();
await migratePostgres({query:(q,p)=>p?engine.query(q,p):engine.exec(q).then(r=>r.at(-1))});
// A table outside the walkin schema, with rows, so both filters have something to act on.
await engine.exec(`CREATE TABLE public.sample_shops(id integer PRIMARY KEY,name text NOT NULL); INSERT INTO public.sample_shops VALUES(1,'a'),(2,'b'),(3,'c')`);
const run=async(q,p=[])=>(await engine.query(q,p)).rows;
const app=express();
app.use(securityHeaders);
app.get('/api/me',(_req,res)=>res.json({id:randomUUID(),email:'admin@example.test',role:'admin',temporary:false}));
app.get('/api/admin/database',databaseController({run}).map);
await registerPages(app);
app.use(express.static('public'));
const server=app.listen(0,'127.0.0.1');
await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port;
mkdirSync('.tmp/ui',{recursive:true});
let browser;
try{
  const executablePath=process.env.WALKIN_BROWSER_PATH||['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
  const page=await browser.newPage({viewport:{width:1280,height:900}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});

  await page.goto(base+'/admin/database');
  await page.getByRole('heading',{name:'Database',level:1}).waitFor();
  // The page opens as a plain list: one row per table.
  const listed=page.locator('.db-list .db-name');
  await listed.first().waitFor();
  const total=await listed.count();
  assert.ok(total>30);
  assert.equal(await page.locator('.schema-node').count(),0);
  assert.equal(await page.locator('.schema-inspector').count(),0,'No details panel until a table is chosen');
  assert.ok(await page.getByRole('link',{name:'Database'}).count()>=1,'Database is in the admin navigation');
  await page.screenshot({path:'.tmp/ui/database-overview.png'});

  // Search narrows by table or column name.
  const search=page.getByRole('searchbox',{name:'Search tables or columns'});
  await search.fill('image_variants');
  assert.equal(await listed.count(),1);
  await page.getByRole('button',{name:'walkin.image_variants',exact:true}).click();
  const detail=page.getByRole('complementary',{name:'Details for walkin.image_variants'});
  await detail.waitFor();
  assert.ok(page.url().endsWith('?table=walkin.image_variants'));
  assert.equal(await detail.locator('.schema-column').count(),7);
  assert.equal(await detail.locator('.schema-column-icon',{hasText:'◆'}).count(),2);
  await search.fill('');
  await page.screenshot({path:'.tmp/ui/database-table.png'});

  // Following a link opens the table it points at, which lists the way back.
  await detail.locator('.schema-column').getByRole('button',{name:'captures',exact:true}).click();
  const captures=page.getByRole('complementary',{name:'Details for walkin.captures'});
  await captures.waitFor();
  assert.ok(await captures.locator('.schema-relation',{hasText:'walkin.image_variants'}).count()>=1);
  await captures.getByRole('button',{name:'Close table details'}).click();
  assert.equal(await page.locator('.schema-inspector').count(),0);

  await page.getByRole('combobox',{name:'Schema'}).selectOption('public');
  assert.ok(await listed.count()<total);
  assert.deepEqual((await page.locator('.db-schema th').allTextContents()).map(text=>text.split(' ')[0]),['public']);
  await page.getByRole('combobox',{name:'Schema'}).selectOption('all');
  await page.getByRole('checkbox',{name:'Hide empty'}).check();
  const filled=await listed.count();
  assert.ok(filled>0&&filled<total);
  await page.getByRole('checkbox',{name:'Hide empty'}).uncheck();

  // The relationship diagram is still there, one click away.
  await page.getByRole('button',{name:'Diagram',exact:true}).click();
  await page.locator('.schema-node').first().waitFor();
  assert.equal(await page.locator('.schema-node').count(),total);
  await page.locator('.schema-edge').first().waitFor({state:'attached'});
  assert.ok(await page.locator('.schema-edge').count()>20);
  await page.screenshot({path:'.tmp/ui/database-diagram.png'});
  assert.deepEqual(errors.filter(e=>!e.includes('404')),[]);
  console.log('Database page passed: '+total+' tables listed, search, filters, table details, links and diagram view.');
}finally{
  await browser?.close();
  server.close();
  await engine.close();
}

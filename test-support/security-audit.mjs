// Bounded reproductions of audit findings, against an in-memory database only.
// These assert vulnerable behavior for evidence; they are NOT passing security regression tests.
// Convert them to expected-safe tests when the associated findings are fixed.
import assert from 'node:assert/strict';
import { randomUUID, scryptSync } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import { migratePostgres } from '../database/postgresql/migrate.mjs';
import { migrateUsers } from '../models/users.js';
import { apiRoutes } from '../routes/api.js';
import { monitor } from '../middlewares/monitor.js';
import { securityHeaders, handleError } from '../middlewares/http.js';

const engine=new PGlite();
const servers=[];
const evidence=[];
const record=(id,observation)=>{evidence.push({id,observation});console.log(JSON.stringify({id,observation}));};
try {
  await migratePostgres({query:async(sql,values)=>values?engine.query(sql,values):(await engine.exec(sql)).at(-1)});
  const run=async(sql,values=[])=>(await engine.query(sql,values)).rows;
  await engine.exec(`CREATE TABLE storefronts (id text PRIMARY KEY,owner text,archived integer DEFAULT 0,created text,
    name text,market text,landmark text,mime text,photo_bytes bytea,road_id text,road_side text,offset_m double precision,frontage_m double precision);
    CREATE TABLE market_roads (id text PRIMARY KEY,market text,area_type text,name text,start_label text,end_label text,length_m double precision);`);
  await migrateUsers(run);
  const password='Audit-fixture-only-password-123';
  const hash='audit-salt:'+scryptSync(password,'audit-salt',64).toString('hex');
  await run("INSERT INTO users (id,email,role,hash) VALUES ($1,'admin@example.test','admin',$3),($2,'collector@example.test','collector',$3)",[randomUUID(),randomUUID(),hash]);
  const db={run,transaction:work=>engine.transaction(tx=>work(async(sql,values=[])=>(await tx.query(sql,values)).rows)),
    list:async(owner,q='',page)=>run('SELECT * FROM storefronts WHERE archived=0'+(owner?' AND owner_user_id=$1':'')+' ORDER BY created DESC'+(page?' LIMIT '+Number(page.limit)+' OFFSET '+Number(page.offset):''),owner?[owner]:[]),
    get:async id=>(await run('SELECT * FROM storefronts WHERE id=$1 AND archived=0',[id]))[0],
    photo:async id=>(await run('SELECT mime,photo_bytes FROM storefronts WHERE id=$1 AND archived=0',[id]))[0],
    add:async(row,bytes)=>run('INSERT INTO storefronts (id,name,market,landmark,created,mime,owner,owner_user_id,photo_bytes,road_id,road_side,offset_m,frontage_m) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',[row.id,row.name,row.market,row.landmark,row.created,row.mime,row.owner,row.owner_user_id,bytes,row.road_id,row.road_side,row.offset_m,row.frontage_m]),
  };
  async function instance() {
    const app=express();app.disable('x-powered-by');app.use(securityHeaders);
    app.use('/api',await apiRoutes(db,monitor(app)));app.use(handleError);
    const server=app.listen(0,'127.0.0.1');servers.push(server);
    await new Promise(resolve=>server.once('listening',resolve));
    return 'http://127.0.0.1:'+server.address().port;
  }
  const primary=await instance(),replica=await instance();
  async function call(method,path,body,auth={},origin=primary) {
    const response=await fetch(origin+path,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...auth},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const bytes=Buffer.from(await response.arrayBuffer());
    return {status:response.status,body:response.headers.get('content-type')?.includes('json')?JSON.parse(bytes):null,bytes,headers:response.headers};
  }
  const staffLogin=async(email,origin=primary)=>{
    const result=await call('POST','/api/login',{email,password},{},origin);assert.equal(result.status,200);
    return {Cookie:result.headers.get('set-cookie').split(';')[0]};
  };
  const admin=await staffLogin('admin@example.test'),collector=await staffLogin('collector@example.test');
  async function consumer(email) {
    const registration=await call('POST','/api/mobile/register',{email,password});assert.equal(registration.status,201);
    const login=await call('POST','/api/mobile/login',{email,password});assert.equal(login.status,200);
    return {id:registration.body.id,auth:{Authorization:'Bearer '+login.body.accessToken}};
  }

  // F01: The victim exists in the feature schema, but has no legacy email/password account.
  const victim=randomUUID();
  await run("INSERT INTO walkin.users (id,email,display_name,role_id) VALUES ($1,'existing-owner@example.test','Existing owner',(SELECT id FROM walkin.roles WHERE tag='business'))",[victim]);
  await run("INSERT INTO walkin.user_addresses (user_id,address_line1,city,country_code) VALUES ($1,'PRIVATE AUDIT FIXTURE ADDRESS','Test City','IN')",[victim]);
  const attacker=await consumer('existing-owner@example.test');
  const stolen=await call('GET','/api/v1/me/addresses',undefined,attacker.auth);
  assert.equal(stolen.status,200);assert.equal(stolen.body.data[0].addressLine1,'PRIVATE AUDIT FIXTURE ADDRESS');
  const [{tag}]=await run('SELECT r.tag FROM walkin.users u JOIN walkin.roles r ON r.id=u.role_id WHERE u.id=$1',[victim]);
  assert.equal(tag,'user');
  record('F01','Unverified registration adopted a pre-existing platform user, read their private address, and changed their business role to user.');

  // F04: A legacy-only consumer has no admin-visible platform identity.
  const legacyOnly=await consumer('legacy-only@example.test');
  assert.equal((await call('GET','/api/mobile/me',undefined,legacyOnly.auth)).status,200);
  const adminUsers=await call('GET','/api/v1/admin/users',undefined,admin);
  assert.equal(adminUsers.body.data.some(user=>user.email==='legacy-only@example.test'),false);
  assert.equal((await call('PATCH','/api/v1/admin/users/'+legacyOnly.id+'/access',{disabled:true},admin)).status,404);
  record('F04','An active legacy-only consumer is absent from admin/users; disabling their known user ID returns 404.');

  // F05: Only the eight-byte PNG signature is required by the upload API.
  const headerOnly=Buffer.from('89504e470d0a1a0a','hex');
  const uploaded=await call('POST','/api/storefronts',{name:'Invalid image fixture',market:'Audit market',photo:headerOnly.toString('base64')},collector);
  assert.equal(uploaded.status,201);
  const download=await call('GET','/api/mobile/storefronts/'+uploaded.body.id+'/photo',undefined,legacyOnly.auth);
  assert.equal(download.status,200);assert.deepEqual(download.bytes,headerOnly);
  record('F05','The authenticated API accepted and served an eight-byte PNG signature as an image, without a decodable image payload.');

  // F06: Current unpublished product edits remain visible through a previously saved basket.
  const shopId=randomUUID(),productId=randomUUID();
  await run("INSERT INTO walkin.shops (id,name,status) VALUES ($1,'Audit shop','published')",[shopId]);
  await run("INSERT INTO walkin.shop_products (id,shop_id,name,price_minor,currency) VALUES ($1,$2,'Published product',500,'INR')",[productId,shopId]);
  assert.equal((await call('PUT','/api/v1/basket/items',{productId,quantity:1},attacker.auth)).status,200);
  assert.equal((await call('DELETE','/api/v1/admin/shops/'+shopId,undefined,admin)).status,204);
  assert.equal((await call('PATCH','/api/v1/admin/products/'+productId,{name:'PRIVATE DRAFT NAME',priceMinor:123456},admin)).status,200);
  assert.equal((await call('GET','/api/v1/products/'+productId,undefined,attacker.auth)).status,404);
  const basket=await call('GET','/api/v1/basket',undefined,attacker.auth);
  assert.equal(basket.body.data.items[0].name,'PRIVATE DRAFT NAME');assert.equal(basket.body.data.items[0].unitPriceMinor,'123456');
  assert.equal(basket.body.data.items[0].available,false);
  record('F06','Product detail correctly returned 404 after parent archival, but the basket exposed the newly edited draft name and price.');

  // F07: Collector disable only removes sessions from the process handling the change.
  const replicaCookie=await staffLogin('collector@example.test',replica);
  assert.equal((await call('PATCH','/api/admin/collectors/collector%40example.test',{disabled:true},admin)).status,200);
  assert.equal((await call('GET','/api/me',undefined,replicaCookie,replica)).status,401);
  assert.equal((await call('PATCH','/api/admin/collectors/collector%40example.test',{disabled:false},admin)).status,200);
  assert.equal((await call('GET','/api/me',undefined,replicaCookie,replica)).status,200);
  record('F07','A collector session on a second app instance became valid again after disable/re-enable, without a new login.');

  // F08: The staff password route rejects already-permanent credentials.
  assert.equal((await call('POST','/api/password',{password:'Replacement-audit-password-456'},admin)).status,400);
  record('F08','An authenticated permanent administrator cannot rotate their password through the provided staff password endpoint.');

  // F02: A lower-privilege successful login clears the shared staff failure counter.
  let failures=0;
  for(let round=0;round<2;round++) {
    for(let i=0;i<24;i++) {assert.equal((await call('POST','/api/login',{email:'admin@example.test',password:'wrong-audit-password'})).status,401);failures++;}
    assert.equal((await call('POST','/api/login',{email:'collector@example.test',password})).status,200);
  }
  record('F02',`${failures} incorrect administrator passwords were accepted for checking in one window because a collector login reset the counter between batches.`);

  // F03: One proxy-facing IP gets one staff bucket, irrespective of forwarded client IP.
  for(let i=0;i<25;i++)assert.equal((await call('POST','/api/login',{email:'nobody@example.test',password:'wrong-audit-password'},{'X-Forwarded-For':'192.0.2.10'})).status,401);
  assert.equal((await call('POST','/api/login',{email:'admin@example.test',password},{'X-Forwarded-For':'192.0.2.20'})).status,429);
  record('F03','25 failures from one forwarded client address blocked correct admin credentials from a different forwarded address; the app does not configure trusted proxies.');
  console.log(JSON.stringify({reproduced:evidence.length,database:'isolated in-memory PGlite',productionRequests:0}));
} finally {
  for(const server of servers)await new Promise(resolve=>server.close(resolve));
  await engine.close();
}

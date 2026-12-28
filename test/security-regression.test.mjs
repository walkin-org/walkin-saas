// Security regression tests. Each block is a finding from the security audit, asserted in its
// fixed state against an isolated in-memory database. No configured database is touched.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import net from 'node:net';
import { once } from 'node:events';
import { randomUUID, scryptSync } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import sharp from 'sharp';
import { migratePostgres } from '../database/postgresql/migrate.mjs';
import { storefrontQueries } from '../models/catalog.js';
import { migrateUsers, migrateAccess } from '../models/users.js';
import { apiRoutes } from '../routes/api.js';
import { monitor } from '../middlewares/monitor.js';
import { securityHeaders, handleError } from '../middlewares/http.js';
import { clientKey } from '../middlewares/limits.js';

test('audit findings stay fixed', async t => {
  const engine=new PGlite();
  const servers=[];
  t.after(async()=>{
    for(const server of servers) {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
    await new Promise(resolve=>setTimeout(resolve,200));
    await engine.close();
  });
  await migratePostgres({query:async(sql,values)=>values?engine.query(sql,values):(await engine.exec(sql)).at(-1)});
  const run=async(sql,values=[])=>(await engine.query(sql,values)).rows;
  await engine.exec(`CREATE TABLE storefronts (id text PRIMARY KEY,owner text,archived integer DEFAULT 0,created text,
    name text,market text,landmark text,mime text,photo_bytes bytea,photo_key text,road_id text,road_side text,offset_m double precision,frontage_m double precision);
    CREATE TABLE market_roads (id text PRIMARY KEY,market text,area_type text,name text,start_label text,end_label text,length_m double precision);`);
  await migrateUsers(run);
  await migrateAccess(run);
  const password='Audit-fixture-only-password-123';
  // Old-format hash: also proves earlier credentials still verify and are upgraded on sign-in.
  const hash='audit-salt:'+scryptSync(password,'audit-salt',64).toString('hex');
  await run("INSERT INTO users (id,email,role,hash,email_verified) VALUES ($1,'admin@example.test','admin',$3,1),($2,'collector@example.test','collector',$3,1)",[randomUUID(),randomUUID(),hash]);
  const db={run,transaction:work=>engine.transaction(tx=>work(async(sql,values=[])=>(await tx.query(sql,values)).rows)),
    ...storefrontQueries(run),
    get:async id=>(await run('SELECT * FROM storefronts WHERE id=$1 AND archived=0',[id]))[0],
    photo:async id=>(await run('SELECT mime,photo_bytes FROM storefronts WHERE id=$1 AND archived=0',[id]))[0],
    add:async(row,bytes)=>run('INSERT INTO storefronts (id,name,market,landmark,created,mime,owner,owner_user_id,photo_bytes,road_id,road_side,offset_m,frontage_m) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',[row.id,row.name,row.market,row.landmark,row.created,row.mime,row.owner,row.owner_user_id,bytes,row.road_id,row.road_side,row.offset_m,row.frontage_m]),
  };
  async function instance(proxies=false) {
    const app=express();app.disable('x-powered-by');app.set('trust proxy',proxies);app.use(securityHeaders);
    app.use('/api',await apiRoutes(db,monitor(app)));app.use(handleError);
    const server=app.listen(0,'127.0.0.1');servers.push(server);
    await new Promise(resolve=>server.once('listening',resolve));
    return 'http://127.0.0.1:'+server.address().port;
  }
  const primary=await instance(),replica=await instance(),proxied=await instance(1);
  async function call(method,path,body,auth={},origin=primary) {
    const response=await fetch(origin+path,{method,redirect:'manual',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...auth},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const bytes=Buffer.from(await response.arrayBuffer());
    return {status:response.status,body:response.headers.get('content-type')?.includes('json')?JSON.parse(bytes):null,bytes,headers:response.headers};
  }
  const staffLogin=async(email,origin=primary,secret=password)=>{
    const result=await call('POST','/api/login',{email,password:secret},{},origin);assert.equal(result.status,200);
    return {Cookie:result.headers.get('set-cookie').split(';')[0]};
  };
  let admin=await staffLogin('admin@example.test');
  const collector=await staffLogin('collector@example.test');
  async function consumer(email) {
    const registration=await call('POST','/api/mobile/register',{email,password});assert.equal(registration.status,201);
    const login=await call('POST','/api/mobile/login',{email,password});assert.equal(login.status,200);
    return {id:registration.body.id,auth:{Authorization:'Bearer '+login.body.accessToken}};
  }

  await t.test('stored password hashes are upgraded to the current cost on sign-in',async()=>{
    const [{hash:stored}]=await run("SELECT hash FROM users WHERE email='admin@example.test'");
    assert.match(stored,/^scrypt:32768:8:3:/);
    assert.equal((await call('GET','/api/me',undefined,admin)).status,200);
  });

  await t.test('F01 registration cannot adopt an existing platform profile',async()=>{
    const victim=randomUUID();
    await run("INSERT INTO walkin.users (id,email,display_name,role_id) VALUES ($1,'existing-owner@example.test','Existing owner',(SELECT id FROM walkin.roles WHERE tag='business'))",[victim]);
    await run("INSERT INTO walkin.user_addresses (user_id,address_line1,city,country_code) VALUES ($1,'PRIVATE AUDIT FIXTURE ADDRESS','Test City','IN')",[victim]);
    const attacker=await consumer('existing-owner@example.test');
    const blocked=await call('GET','/api/v1/me/addresses',undefined,attacker.auth);
    assert.equal(blocked.status,409);assert.equal(blocked.body.error.code,'identity_conflict');
    assert.equal(JSON.stringify(blocked.body).includes('PRIVATE'),false);
    const [{tag}]=await run('SELECT r.tag FROM walkin.users u JOIN walkin.roles r ON r.id=u.role_id WHERE u.id=$1',[victim]);
    assert.equal(tag,'business');
  });

  const shopper=await consumer('shopper@example.test');

  await t.test('F04 every consumer is listed and can be disabled by an administrator',async()=>{
    const legacyOnly=await consumer('legacy-only@example.test');
    const users=await call('GET','/api/v1/admin/users?limit=100',undefined,admin);
    assert.ok(users.body.data.some(user=>user.email==='legacy-only@example.test' && user.role==='user' && user.disabled===false));
    assert.equal((await call('PATCH','/api/v1/admin/users/'+legacyOnly.id+'/access',{disabled:true},admin)).status,200);
    assert.equal((await call('GET','/api/mobile/me',undefined,legacyOnly.auth)).status,401);
    assert.equal((await call('POST','/api/mobile/login',{email:'legacy-only@example.test',password})).status,401);
  });

  await t.test('F05 uploads must decode as images and are stored without metadata',async()=>{
    const headerOnly=Buffer.from('89504e470d0a1a0a','hex');
    assert.equal((await call('POST','/api/storefronts',{name:'Invalid image fixture',market:'Audit market',photo:headerOnly.toString('base64')},collector)).status,400);
    const tagged=await sharp({create:{width:8,height:8,channels:3,background:'#c38c00'}}).jpeg().withExif({IFD0:{Copyright:'PRIVATE DEVICE OWNER'}}).toBuffer();
    assert.ok(tagged.includes('PRIVATE DEVICE OWNER'));
    const uploaded=await call('POST','/api/storefronts',{name:'Tagged photo',market:'Audit market',photo:tagged.toString('base64')},collector);
    assert.equal(uploaded.status,201);
    const smaller=await call('GET','/api/mobile/storefronts/'+uploaded.body.id+'/photo?size=small',undefined,shopper.auth);
    assert.equal(smaller.headers.get('content-type'),'image/webp');
    assert.equal(smaller.headers.get('cache-control'),'private, no-cache');
    assert.equal((await sharp(smaller.bytes).metadata()).exif,undefined);
    assert.equal((await call('GET','/api/mobile/storefronts/'+uploaded.body.id+'/photo?size=small')).status,401);
    const download=await call('GET','/api/mobile/storefronts/'+uploaded.body.id+'/photo',undefined,shopper.auth);
    assert.equal(download.status,200);assert.equal(download.headers.get('content-type'),'image/jpeg');
    assert.equal(download.bytes.includes('PRIVATE DEVICE OWNER'),false);
    const stored=await sharp(download.bytes).metadata();
    assert.equal(stored.width,8);assert.equal(stored.exif,undefined);
  });

  await t.test('F06 the basket does not reveal unpublished product details',async()=>{
    const shopId=randomUUID(),productId=randomUUID();
    await run("INSERT INTO walkin.shops (id,name,status) VALUES ($1,'Audit shop','published')",[shopId]);
    await run("INSERT INTO walkin.shop_products (id,shop_id,name,price_minor,currency) VALUES ($1,$2,'Published product',500,'INR')",[productId,shopId]);
    assert.equal((await call('PUT','/api/v1/basket/items',{productId,quantity:1},shopper.auth)).status,200);
    assert.equal((await call('GET','/api/v1/basket',undefined,shopper.auth)).body.data.items[0].name,'Published product');
    assert.equal((await call('DELETE','/api/v1/admin/shops/'+shopId,undefined,admin)).status,204);
    assert.equal((await call('PATCH','/api/v1/admin/products/'+productId,{name:'PRIVATE DRAFT NAME',priceMinor:123456},admin)).status,200);
    const basket=await call('GET','/api/v1/basket',undefined,shopper.auth);
    const [item]=basket.body.data.items;
    assert.equal(item.productId,productId);assert.equal(item.available,false);
    assert.equal(item.name,null);assert.equal(item.unitPriceMinor,null);
    assert.equal(JSON.stringify(basket.body).includes('PRIVATE DRAFT NAME'),false);
    assert.deepEqual(basket.body.data.totals,{});
  });

  await t.test('the database map is for administrators only and holds no row contents',async()=>{
    assert.equal((await call('GET','/api/admin/database')).status,401);
    assert.equal((await call('GET','/api/admin/database',undefined,collector)).status,403);
    const map=await call('GET','/api/admin/database',undefined,admin);
    assert.equal(map.status,200);
    assert.ok(map.body.tables.some(table=>table.id==='public.users'&&table.rows>0));
    const text=JSON.stringify(map.body);
    assert.equal(text.includes('admin@example.test'),false);
    assert.equal(text.includes('collector@example.test'),false);
  });

  await t.test('permanent storefront delete is for administrators only and is audited',async()=>{
    const id='3b241101-e2bb-4255-8caf-4136c566a962';
    await run('INSERT INTO storefronts(id,owner,archived,created) VALUES($1,$2,1,$3)',[id,'collector@example.test',new Date().toISOString()]);
    assert.equal((await call('DELETE','/api/admin/storefronts/'+id,undefined,collector)).status,403);
    assert.equal((await run('SELECT 1 FROM storefronts WHERE id=$1',[id])).length,1);
    assert.equal((await call('DELETE','/api/admin/storefronts/not-an-id',undefined,admin)).status,404);
    // Archived records can be deleted too, so their stored photos do not linger.
    assert.equal((await call('DELETE','/api/admin/storefronts/'+id,undefined,admin)).status,204);
    assert.equal((await run('SELECT 1 FROM storefronts WHERE id=$1',[id])).length,0);
    assert.equal((await call('DELETE','/api/admin/storefronts/'+id,undefined,admin)).status,404);
  });

  await t.test('F07 staff sessions are shared by every instance and stay revoked',async()=>{
    assert.equal((await call('GET','/api/me',undefined,collector,replica)).status,200);
    assert.equal((await call('PATCH','/api/admin/collectors/collector%40example.test',{disabled:true},admin)).status,200);
    assert.equal((await call('GET','/api/me',undefined,collector,replica)).status,401);
    assert.equal((await call('PATCH','/api/admin/collectors/collector%40example.test',{disabled:false},admin)).status,200);
    assert.equal((await call('GET','/api/me',undefined,collector,replica)).status,401);
    assert.equal((await call('GET','/api/me',undefined,collector)).status,401);
  });

  await t.test('F08 an administrator can change their own password',async()=>{
    const next='Replacement-audit-password-456';
    assert.equal((await call('POST','/api/password',{password:next},admin)).status,401);
    assert.equal((await call('POST','/api/password',{password:next,currentPassword:'Wrong-current-password-000'},admin)).status,401);
    const elsewhere=await staffLogin('admin@example.test',replica);
    const changed=await call('POST','/api/password',{password:next,currentPassword:password},admin);
    assert.equal(changed.status,204);
    assert.equal((await call('GET','/api/me',undefined,admin)).status,401);
    assert.equal((await call('GET','/api/me',undefined,elsewhere,replica)).status,401);
    admin={Cookie:changed.headers.get('set-cookie').split(';')[0]};
    assert.equal((await call('GET','/api/me',undefined,admin)).status,200);
    assert.equal((await call('POST','/api/login',{email:'admin@example.test',password})).status,401);
    await run("DELETE FROM auth_throttle WHERE key='account:admin@example.test'");
  });

  await t.test('administrator changes and sign-ins are written to the audit trail',async()=>{
    const log=(await call('GET','/api/admin/audit?limit=500',undefined,admin)).body;
    for(const action of ['login.success','login.failed','password.changed','admin.patch','admin.delete']) assert.ok(log.some(entry=>entry.action===action),action);
    assert.ok(log.some(entry=>entry.action==='admin.patch' && entry.actor==='admin@example.test' && entry.target.includes('/admin/collectors/') && entry.outcome==='200'));
    assert.equal((await call('GET','/api/admin/audit',undefined,collector)).status,401);
  });

  await t.test('API reference and hardening headers',async()=>{
    for(const path of ['/api/openapi.json','/api/docs/','/api/docs/init.js','/api/docs/assets/swagger-ui.css']) assert.equal((await call('GET',path)).status,401,path);
    assert.equal((await call('GET','/api/docs/',undefined,shopper.auth)).status,401);
    const spec=await call('GET','/api/openapi.json',undefined,admin);
    assert.equal(spec.status,200);assert.ok(spec.body.paths['/api/password-reset/confirm']);
    assert.equal(spec.headers.get('x-frame-options'),'DENY');
    assert.equal(spec.headers.get('x-content-type-options'),'nosniff');
    assert.match(spec.headers.get('content-security-policy'),/form-action 'self'/);
    // An oversized body from an unauthenticated caller is rejected before it is parsed.
    assert.equal((await call('POST','/api/v1/collections',{name:'x'.repeat(200000)})).status,401);
    assert.equal((await call('PATCH','/api/v1/me',{avatarKey:'users/'+randomUUID()+'/a.jpg'},shopper.auth)).status,422);
    assert.equal((await call('PATCH','/api/v1/me',{avatarKey:'users/'+shopper.id+'/a.jpg'},shopper.auth)).status,200);
  });

  await t.test('F03 limits follow the forwarded client address and IPv6 networks share a key',async()=>{
    assert.equal(clientKey({ip:'2001:db8:1:2:aaaa:bbbb:cccc:dddd'}),clientKey({ip:'2001:db8:1:2::1'}));
    assert.notEqual(clientKey({ip:'2001:db8:1:2::1'}),clientKey({ip:'2001:db8:1:3::1'}));
    assert.equal(clientKey({ip:'::ffff:192.0.2.7'}),'192.0.2.7');
    const from=address=>({'X-Forwarded-For':address});
    for(let i=0;i<25;i++) assert.equal((await call('POST','/api/login',{email:'nobody'+i+'@example.test',password:'wrong-audit-password'},from('192.0.2.10'),proxied)).status,401);
    assert.equal((await call('POST','/api/login',{email:'collector@example.test',password},from('192.0.2.10'),proxied)).status,429);
    assert.equal((await call('POST','/api/login',{email:'collector@example.test',password},from('192.0.2.20'),proxied)).status,200);
  });

  await t.test('F02 a successful sign-in elsewhere does not reset the failure count',async()=>{
    const from={'X-Forwarded-For':'192.0.2.30'};
    for(let i=0;i<20;i++) assert.equal((await call('POST','/api/login',{email:'admin@example.test',password:'wrong-audit-password'},from,proxied)).status,401);
    assert.equal((await call('POST','/api/login',{email:'admin@example.test',password:'wrong-audit-password'},from,proxied)).status,429);
    assert.equal((await call('POST','/api/login',{email:'collector@example.test',password},from,proxied)).status,200);
    // Still locked for networks the account has never used, even with the right password.
    assert.equal((await call('POST','/api/login',{email:'admin@example.test',password:'Replacement-audit-password-456'},{'X-Forwarded-For':'192.0.2.31'},proxied)).status,429);
  });

  await t.test('strangers cannot lock an account out of a network it already uses',async()=>{
    const sign=(secret,address)=>call('POST','/api/login',{email:'admin@example.test',password:secret},{'X-Forwarded-For':address},proxied);
    const right='Replacement-audit-password-456';
    await run("DELETE FROM auth_throttle WHERE key LIKE 'account:%'");
    assert.equal((await sign(right,'192.0.2.40')).status,200);
    for(let i=0;i<21;i++) await sign('wrong-audit-password','198.51.100.'+i);
    assert.equal((await sign(right,'198.51.100.200')).status,429);
    assert.equal((await sign(right,'192.0.2.40')).status,200);
    // The familiar network is still limited by its own wrong guesses.
    for(let i=0;i<20;i++) await sign('wrong-audit-password','192.0.2.40');
    assert.equal((await sign(right,'192.0.2.40')).status,429);
  });

  await t.test('email verification, takeover-proof registration and password reset',async()=>{
    const mails=[];
    const smtp=net.createServer(socket=>{
      socket.setEncoding('utf8');socket.write('220 localhost test relay\r\n');
      let buffer='',receiving=false,body='';
      socket.on('data',chunk=>{
        buffer+=chunk;
        while(buffer.includes('\r\n')) {
          const index=buffer.indexOf('\r\n'),line=buffer.slice(0,index);buffer=buffer.slice(index+2);
          if(receiving && line!=='.') {body+=line+'\n';continue;}
          if(line==='DATA') {body='';receiving=true;socket.write('354 Send body\r\n');}
          else if(line==='QUIT') socket.end('221 Bye\r\n');
          else {if(receiving) mails.push(body.replace(/=\n/g,'').replace(/=([0-9A-F]{2})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16))));receiving=false;socket.write('250 OK\r\n');}
        }
      });
    });
    smtp.listen(0,'127.0.0.1');await once(smtp,'listening');
    const saved={...process.env};
    Object.assign(process.env,{SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.address().port),SMTP_USER:'',MAIL_FROM:'studio@example.test',APP_URL:'http://localhost:3000'});
    try {
      const origin=await instance();
      const mailed=async(address,pattern)=>{
        for(let i=0;i<100;i++) {
          const index=mails.findLastIndex(mail=>mail.includes('To: '+address) && pattern.test(mail));
          if(index>=0) return pattern.exec(mails.splice(index,1)[0])[1];
          await new Promise(resolve=>setTimeout(resolve,50));
        }
        throw new Error('No email for '+address);
      };
      const confirm=tokenValue=>fetch(origin+'/api/verify-email',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'token='+tokenValue});
      const email='new-user@example.test',secret='Owner-chosen-password-123';
      // Somebody else registers the address first; they can never confirm it.
      const squat=await call('POST','/api/mobile/register',{email,password:'Squatter-password-99999'},{},origin);
      assert.equal(squat.status,202);assert.deepEqual(squat.body,{email,verification:'pending'});
      const staleLink=await mailed(email,/verify-email\?token=([\w-]{32})/);
      assert.equal((await call('POST','/api/mobile/login',{email,password:'Squatter-password-99999'},{},origin)).status,403);
      // The real owner registers the same address and gets the same answer.
      const owner=await call('POST','/api/mobile/register',{email,password:secret},{},origin);
      assert.deepEqual([owner.status,owner.body],[202,squat.body]);
      const link=await mailed(email,/verify-email\?token=([\w-]{32})/);
      assert.equal((await confirm(staleLink)).status,400);
      // Opening the link (as a mail scanner would) does not verify; pressing the button does.
      const opened=await fetch(origin+'/api/verify-email?token='+link);
      assert.equal(opened.status,200);assert.match(await opened.text(),/<form method="post"/);
      assert.equal((await call('POST','/api/mobile/login',{email,password:secret},{},origin)).status,403);
      assert.equal((await confirm(link)).status,200);
      assert.equal((await confirm(link)).status,400);
      assert.equal((await call('POST','/api/mobile/login',{email,password:'Squatter-password-99999'},{},origin)).status,401);
      const session=await call('POST','/api/mobile/login',{email,password:secret},{},origin);
      assert.equal(session.status,200);
      const auth={Authorization:'Bearer '+session.body.accessToken};
      // Registering a confirmed address again looks identical and changes nothing.
      const repeat=await call('POST','/api/mobile/register',{email,password:'Another-password-55555'},{},origin);
      assert.deepEqual([repeat.status,repeat.body],[202,squat.body]);
      assert.match(await mailed(email,/(already have one)/),/already/);
      assert.equal((await call('GET','/api/mobile/me',undefined,auth,origin)).status,200);
      // Reset: same answer for unknown addresses, one-time code, every session ends.
      const unknown=await call('POST','/api/password-reset',{email:'nobody@example.test'},{},origin);
      const known=await call('POST','/api/password-reset',{email},{},origin);
      assert.deepEqual([unknown.status,unknown.body],[202,known.body]);
      const code=await mailed(email,/Reset code for the app: ([\w-]{32})/);
      assert.equal((await call('POST','/api/password-reset/confirm',{token:'A'.repeat(32),password:'Reset-password-7777777'},{},origin)).status,400);
      assert.equal((await call('POST','/api/password-reset/confirm',{token:code,password:'short'},{},origin)).status,400);
      assert.equal((await call('POST','/api/password-reset/confirm',{token:code,password:'Reset-password-7777777'},{},origin)).status,204);
      assert.equal((await call('POST','/api/password-reset/confirm',{token:code,password:'Reset-password-8888888'},{},origin)).status,400);
      assert.equal((await call('GET','/api/mobile/me',undefined,auth,origin)).status,401);
      assert.equal((await call('POST','/api/mobile/login',{email,password:secret},{},origin)).status,401);
      assert.equal((await call('POST','/api/mobile/login',{email,password:'Reset-password-7777777'},{},origin)).status,200);
    } finally {
      for(const key of ['SMTP_HOST','SMTP_PORT','SMTP_USER','MAIL_FROM','APP_URL']) {if(saved[key]===undefined) delete process.env[key];else process.env[key]=saved[key];}
      smtp.close();
    }
  });
});

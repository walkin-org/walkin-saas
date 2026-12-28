import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { collectorsApp, password } from '../test-support/collectors-app.mjs';

test('administrators can list, resend, change and remove invitations', async t => {
  const {origin,run,inbox,mail,person,close}=await collectorsApp();t.after(close);
  let admin={};
  async function call(method,path,body,auth=admin) {
    const response=await fetch(origin+'/api/'+path,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...auth},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const text=await response.text();
    return {status:response.status,body:text?JSON.parse(text):null,cookie:{Cookie:response.headers.get('set-cookie')?.split(';')[0]}};
  }
  const login=(email,secret)=>call('POST','login',{email,password:secret},{});
  const find=async email=>(await call('GET','admin/collectors')).body.find(row=>row.email===email);
  const at=email=>'admin/collectors/'+encodeURIComponent(email);
  admin=(await login('admin@example.test',password)).cookie;

  await t.test('a waiting invitation can be sent again, and only the newest password works',async()=>{
    assert.equal((await call('POST','admin/collectors',{email:'New@Example.test',displayName:'  Asha  '})).status,201);
    const listed=await find('new@example.test');
    assert.equal(listed.display_name,'Asha');assert.equal(listed.delivery,'sent');assert.equal(listed.shops,0);assert.ok(listed.created_at);assert.equal('hash' in listed,false);
    const early=await login('new@example.test',inbox[0].password);assert.equal(early.status,200);
    assert.equal((await call('POST',at('new@example.test')+'/invitation',{})).status,200);
    assert.equal(inbox.length,2);assert.notEqual(inbox[1].password,inbox[0].password);
    assert.equal((await call('GET','me',undefined,early.cookie)).status,401);
    assert.equal((await login('new@example.test',inbox[0].password)).status,401);
    assert.equal((await login('new@example.test',inbox[1].password)).status,200);
  });

  await t.test('changing the address moves the invitation, including a road profile made for it',async()=>{
    const {id}=await find('new@example.test');
    await run("INSERT INTO walkin.users(id,email,display_name,role_id) VALUES ($1,'new@example.test','Asha',(SELECT id FROM walkin.roles WHERE tag='volunteer'))",[id]);
    await person('taken@example.test','consumer');
    assert.equal((await call('PATCH',at('new@example.test'),{email:'taken@example.test'})).status,409);
    assert.equal((await call('PATCH',at('new@example.test'),{email:'nope'})).status,400);
    assert.equal((await call('PATCH',at('new@example.test'),{email:'moved@example.test',displayName:'Asha K'})).status,200);
    assert.equal(inbox.at(-1).to,'moved@example.test');
    assert.equal(await find('new@example.test'),undefined);
    assert.equal((await find('moved@example.test')).id,id);
    assert.deepEqual((await run('SELECT email,display_name FROM walkin.users WHERE id=$1',[id]))[0],{email:'moved@example.test',display_name:'Asha K'});
    assert.equal((await login('new@example.test',inbox[1].password)).status,401);
    assert.equal((await login('moved@example.test',inbox.at(-1).password)).status,200);
  });

  await t.test('a failed delivery is shown and can be retried',async()=>{
    mail.reject=true;
    assert.equal((await call('POST',at('moved@example.test')+'/invitation',{})).status,502);
    assert.equal((await find('moved@example.test')).delivery,'failed');
    mail.reject=false;
    assert.equal((await call('POST',at('moved@example.test')+'/invitation',{})).status,200);
    assert.equal((await find('moved@example.test')).delivery,'sent');
  });

  await t.test('one address cannot be flooded with invitations',async()=>{
    assert.equal((await call('POST','admin/collectors',{email:'often@example.test'})).status,201);
    const results=[];for(let i=0;i<6;i++)results.push((await call('POST',at('often@example.test')+'/invitation',{})).status);
    assert.deepEqual(results,[200,200,200,200,200,429]);
  });

  await t.test('removing an invitation ends its password and frees the address',async()=>{
    const secret=inbox.findLast(item=>item.to==='moved@example.test').password;
    assert.equal((await call('DELETE',at('moved@example.test'))).status,204);
    assert.equal((await login('moved@example.test',secret)).status,401);
    assert.equal(await find('moved@example.test'),undefined);
    assert.equal((await run("SELECT 1 FROM walkin.users WHERE email='moved@example.test'")).length,0);
    assert.equal((await call('DELETE',at('moved@example.test'))).status,404);
    assert.equal((await call('POST','admin/collectors',{email:'moved@example.test'})).status,201);
  });

  await t.test('a collector with shops or road work is kept; others can be removed',async()=>{
    const busy=await person('busy@example.test','collector','Busy');
    await run("INSERT INTO storefronts (id,name,market,owner,owner_user_id,archived) VALUES ('s1','Shop','M','busy@example.test',$1,1)",[busy]);
    assert.equal((await find('busy@example.test')).shops,1);
    assert.equal((await call('DELETE',at('busy@example.test'))).status,409);
    assert.ok(await find('busy@example.test'));
    const walker=await person('walker@example.test','collector');
    await run("INSERT INTO walkin.users(id,email,display_name,role_id) VALUES ($1,'walker@example.test','W',(SELECT id FROM walkin.roles WHERE tag='volunteer'))",[walker]);
    // Every survey action a collector takes is recorded against them.
    await run("INSERT INTO walkin.survey_audit(actor,action,subject,reason) VALUES ($1,'walk',$2,'walk')",[walker,randomUUID()]);
    assert.equal((await call('DELETE',at('walker@example.test'))).status,409);
    assert.equal((await run('SELECT 1 FROM walkin.users WHERE id=$1',[walker])).length,1);
    await person('idle@example.test','collector');
    assert.equal((await call('DELETE',at('idle@example.test'))).status,204);
  });

  await t.test('active collectors keep their login; names and access can change',async()=>{
    assert.equal((await call('PATCH',at('busy@example.test'),{email:'other@example.test'})).status,409);
    assert.equal((await call('POST',at('busy@example.test')+'/invitation',{})).status,409);
    assert.equal((await call('PATCH',at('busy@example.test'),{displayName:''})).status,200);
    assert.equal((await find('busy@example.test')).display_name,null);
    assert.equal((await call('PATCH',at('busy@example.test'),{})).status,400);
    assert.equal((await call('PATCH',at('busy@example.test'),{displayName:'x'.repeat(121)})).status,400);
    const session=(await login('busy@example.test',password)).cookie;
    assert.equal((await call('PATCH',at('busy@example.test'),{disabled:true})).status,200);
    assert.equal((await call('GET','me',undefined,session)).status,401);
  });

  await t.test('only administrators can use these, and never on other accounts',async()=>{
    await call('PATCH',at('busy@example.test'),{disabled:false});
    const collector=(await login('busy@example.test',password)).cookie;
    assert.equal((await call('DELETE',at('often@example.test'),undefined,collector)).status,403);
    assert.equal((await call('POST',at('often@example.test')+'/invitation',{},collector)).status,403);
    for(const email of ['admin@example.test','taken@example.test']){
      assert.equal((await call('DELETE',at(email))).status,404);
      assert.equal((await call('PATCH',at(email),{disabled:true})).status,404);
      assert.equal((await call('POST',at(email)+'/invitation',{})).status,404);
    }
    assert.ok((await call('GET','admin/audit')).body.some(row=>row.action==='admin.delete'&&row.target.includes('moved')));
  });
});

// Isolated end-to-end smoke test. No .env, production data, network services or AWS credentials.
import {chromium} from 'playwright';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {buildClient} from '../client-build.js';

await buildClient();
await mkdir('.tmp/ui',{recursive:true});
const dir=await mkdtemp(join(tmpdir(),'road-browser-'));
const adminPassword=randomUUID(), adminEmail='studio@example.test';
const proc=spawn(process.execPath,['dev-local.js'],{windowsHide:true,env:{
  PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:tmpdir(),TMP:tmpdir(),HOST:'127.0.0.1',PORT:'0',
  STRIP_ACCESS:'members',STRIP_MEMORY_MB:'0',ADMIN_EMAIL:adminEmail,ADMIN_PASSWORD:adminPassword,DATA_DIR:dir,LOCAL_DATABASE_DIR:join(dir,'pg'),NODE_ENV:'test'
},stdio:['ignore','pipe','inherit']});
let browser;
const base=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Startup timeout')),60000);
  proc.stdout.on('data',data=>{
    const url=String(data).match(/http:\/\/127\.0\.0\.1:\d+/);
    if(url){clearTimeout(timer);resolve(url[0]);}
  });
  proc.once('exit',()=>{clearTimeout(timer);reject(Error('Test server stopped'));});
});
const errors=[];
try{
  const url=await base;
  const executablePath=process.env.WALKIN_BROWSER_PATH||['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
  async function login(email,password,path,width){
    const context=await browser.newContext({viewport:{width,height:900},geolocation:{latitude:18,longitude:73.0002,accuracy:3},permissions:['geolocation']});
    const page=await context.newPage();
    page.setDefaultTimeout(16000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),new URL(r.url()).pathname);});
    page.on('dialog',d=>d.accept('Checked the complete side'));
    const response=await context.request.post(url+'/api/login',{data:{email,password}});
    assert.equal(response.status(),200);
    await page.goto(url+path);
    return page;
  }
  const click=(p,name)=>p.getByRole('button',{name,exact:true}).click();
  const admin=await login(adminEmail,adminPassword,'/admin/surveys',1320);
  await click(admin,'Assign');
  for(const [field,value] of Object.entries({market:'Pilot market',city:'Pune',road:'Arcade Lane',startLabel:'Clock tower',endLabel:'Bus stand',path:'18,73\n18,73.001\n18.001,73.001'}))
    await admin.locator('[name="'+field+'"]').fill(value);
  // Each card stacks its heading, hint and form; the fields span the card instead of being squeezed beside the heading.
  const card=await admin.locator('.survey-grid article').first().boundingBox(),road=await admin.locator('[name="road"]').boundingBox();
  assert.ok(road.width>card.width*0.8,'Form fields use the full card width');
  assert.ok((await admin.getByRole('heading',{name:'Draw a road'}).boundingBox()).height<40,'Heading stays on one line');
  await admin.screenshot({path:'.tmp/ui/survey-assign.png',fullPage:true});
  await click(admin,'Save road');
  await admin.locator('select[name=roadId]').selectOption({index:1});
  await admin.locator('select[name=collectorId]').selectOption({index:1});
  await click(admin,'Assign side');
  await click(admin,'Roads');
  await admin.getByText('left · assigned').waitFor();
  const field=await login('collector@example.test','CollectorTest123!','/collector/walks',390);
  await field.getByText('Position 1').waitFor();
  const p=Buffer.alloc(1200*1200);
  for(let i=0;i<p.length;i++)p[i]=(Math.floor(i/1200/24)+Math.floor(i%1200/24))%2?215:55;
  const buffer=await sharp(p,{raw:{width:1200,height:1200,channels:1}}).png().toBuffer();
  await field.context().setOffline(true);
  await field.locator('[name=shopName]').fill('Tea counter');
  await field.locator('[name=photo]').setInputFiles({name:'test.png',mimeType:'image/png',buffer});
  await click(field,'Save on device');
  await field.getByText('Position 2').waitFor();
  await field.screenshot({path:'.tmp/ui/strip-field.png',fullPage:true});
  assert.ok(await field.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await field.context().setOffline(false);
  await field.getByText('Uploads confirmed.').waitFor();
  await click(field,'Finish walk');
  await field.getByText('Submitted for review.').waitFor();
  console.log('Offline capture, reconnection and submission passed.');
  await admin.getByRole('button',{name:/^Review ·/}).click();
  for(let i=0;i<10 && !(await admin.locator('canvas').count());i++){
    await admin.waitForTimeout(1000);
    await click(admin,'Refresh');
  }
  await admin.locator('canvas').waitFor();
  await admin.waitForFunction(()=>document.querySelector('.survey-photo img')?.naturalWidth>0);
  assert.ok(Number(await admin.locator('input[name=offset]').inputValue())>0, 'GPS should project onto the assigned road');
  const box=await admin.locator('canvas').boundingBox();
  await admin.mouse.move(box.x+6,box.y+6);await admin.mouse.down();await admin.mouse.move(box.x+98,box.y+56);await admin.mouse.up();
  await admin.getByText('Undo mask · 1').waitFor();
  await admin.locator('.survey-review select').selectOption('new');
  await admin.locator('input[name=reason]').fill('Cleared after redaction');
  await admin.locator('input[name=privacy]').check();
  await admin.screenshot({path:'.tmp/ui/strip-review.png',fullPage:true});
  await click(admin,'Approve photo');
  await admin.getByText(/No photos awaiting review/).waitFor();
  await click(admin,'Roads');await click(admin,'Review side and publish');
  await click(admin,'Preview strip');
  await admin.getByText(/L1 · Tea counter/).waitFor();
  await admin.waitForFunction(()=>document.querySelector('.survey figure img')?.naturalWidth>0);
  assert.deepEqual(errors,[]);
  await admin.screenshot({path:'.tmp/ui/strip-live.png',fullPage:true});
  console.log('Review, redaction, publication and visible tile passed.');
  const path=await admin.getByText('Open road view').getAttribute('href');
  let source;
  for(let attempt=0;attempt<20&&source!=='snapshot';attempt++){
    const response=await admin.request.get(url+'/api/v1/roads/'+path.split('/').at(-1)+'/strip');
    source=response.headers()['x-strip-source'];
    if(source!=='snapshot')await admin.waitForTimeout(500);
  }
  assert.equal(source,'snapshot','worker must build a readable strip snapshot');
  console.log('Published snapshot served through the authenticated API.');
  const reader=await browser.newPage({viewport:{width:390,height:810},deviceScaleFactor:2});
  const requested=[];
  reader.on('request',r=>{
    if(r.url().includes('/strip-images/'))requested.push(r.url().split('/').at(-1));
  });
  reader.setDefaultTimeout(15000);
  reader.on('pageerror',e=>errors.push(e.message));
  const member={email:'reader@example.test',password:randomUUID()};
  const created=await reader.request.post(url+'/api/mobile/register',{data:member});
  assert.equal(created.status(),201);
  await reader.goto(url+path);
  await reader.getByText('Member sign in').waitFor();
  await reader.locator('[name=email]').fill(member.email);
  await reader.locator('[name=password]').fill(member.password);
  await click(reader,'Sign in');
  await reader.waitForFunction(()=>document.querySelector('.street figure img[data-size=small]')?.naturalWidth===360);
  assert.deepEqual(requested.slice().sort(),['placeholder','small']);
  await reader.screenshot({path:'.tmp/ui/strip-reader.png'});
  assert.ok(await reader.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await click(reader,'Enlarge Tea counter');
  await reader.waitForFunction(()=>document.querySelector('dialog img[data-size=full]')?.naturalWidth>0);
  await reader.keyboard.press('Escape');
  await reader.locator('dialog.strip-detail').waitFor({state:'detached'});
  assert.equal(requested.filter(s=>s==='full').length,1);
  assert.equal(requested.length,3);
  await click(reader,'Report');
  await click(reader,'Send report');
  await reader.getByText('Report received.').waitFor();
  assert.equal(await reader.locator('figure').count(),0);
  await click(admin,'Refresh');
  await admin.getByRole('button',{name:/^Reports .* 1$/}).click();
  await click(admin,'accepted');
  await admin.getByText('No open reports.').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Member road view, privacy hold and report resolution passed.');
}finally{
  try{if(browser)for(const ctx of browser.contexts())for(const page of ctx.pages()){
    const status=await page.locator('.survey [role=status]').textContent({timeout:500}).catch(()=>'');
    if(status)console.log('Last status',status);
  }}finally{
    await browser?.close();
    if(proc.exitCode===null&&!proc.killed){const done=once(proc,'exit');proc.kill();await done;}
    await rm(dir,{recursive:true,force:true,maxRetries:3});
  }
}

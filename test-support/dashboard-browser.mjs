// Browser UI checks use an isolated HTTP fixture; never the configured application database.
import sharp from 'sharp';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import express from 'express';
import { chromium } from 'playwright';
import { buildClient } from '../client-build.js';
import { registerPages } from '../routes/page-loading.js';
import { securityHeaders } from '../middlewares/http.js';

await buildClient();
const root=fileURLToPath(new URL('../',import.meta.url));
const output=join(root,'.tmp','ui');await mkdir(output,{recursive:true});
const images=['tea-counter.png','cloth-room.png','copper-works.png','paper-house.png'];
let rows=['The Tea Counter','Cloth Room','Copper Works','Paper House','Arcade Books','Corner Provisions'].map((name,index)=>({
  id:'capture-'+index,name,market:index<4?'Demo Arcade Market':'Central Market',landmark:'',created:`2026-12-0${6-index}T09:30:00.000Z`,
  mime:index===4?'':'image/png',owner:'collector@example.test',road_id:index<3?'road-demo':null,road_side:index<3?'left':null,offset_m:index<3?index*10:null,frontage_m:index<3?8:null,image:images[index%4],
}));
const road={id:'road-demo',market:'Demo Arcade Market',name:'Arcade Lane',start_label:'Clock tower',end_label:'West gate',length_m:100};
const writes=[];let failSave=false,failList=false,role='collector';
const app=express();app.use(securityHeaders);app.use(express.json({limit:'7mb'}));
app.get('/api/me',(_req,res)=>res.json({id:'test-user',email:'collector@example.test',role,temporary:false}));
app.get('/api/storefronts',(_req,res)=>{if(failList){failList=false;return res.status(503).json({error:'Collection temporarily unavailable.'});}res.json(rows);});
app.get('/api/roads',(_req,res)=>res.json([road]));
app.post('/api/roads',(req,res)=>res.status(201).json({...req.body,id:'new-road'}));
app.get('/api/storefronts/:id/photo',(req,res)=>{
  const row=rows.find(item=>item.id===req.params.id);
  if(row?.bytes)return res.type(row.mime).send(row.bytes);
  if(!row?.mime)return res.sendStatus(404);
  res.sendFile(join(root,'datasets','demo-market',row.image));
});
const save=(req,res)=>{
  if(failSave){failSave=false;return res.status(503).json({error:'Storage is temporarily unavailable.'});}
  writes.push({method:req.method,body:req.body});
  const previous=rows.find(item=>item.id===req.params.id);
  const record={...previous,id:previous?.id || 'new-'+writes.length,name:req.body.name,market:req.body.market,landmark:req.body.landmark,
    created:previous?.created || new Date().toISOString(),mime:req.body.photo?'image/png':previous?.mime || '',
    bytes:req.body.photo?Buffer.from(req.body.photo,'base64'):previous?.bytes,owner:'collector@example.test',
    road_id:req.body.placement?.roadId || null,road_side:req.body.placement?.side || null,offset_m:req.body.placement?.offsetM ?? null,frontage_m:req.body.placement?.frontageM ?? null};
  rows=previous?rows.map(row=>row.id===previous.id?record:row):[record,...rows];
  res.status(previous?200:201).json({...record,bytes:undefined});
};
app.post('/api/storefronts',save);app.put('/api/storefronts/:id',save);
app.delete('/api/storefronts/:id',(req,res)=>{rows=rows.filter(row=>row.id!==req.params.id);res.sendStatus(204);});
await registerPages(app);app.use(express.static(join(root,'public')));
const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser,page;
try {
  const executablePath=process.env.WALKIN_BROWSER_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
  page=await browser.newPage({viewport:{width:1440,height:1080},deviceScaleFactor:1});
  page.setDefaultTimeout(10000);
  const runtimeErrors=[];page.on('pageerror',error=>runtimeErrors.push(error.message));
  const cspErrors=[];page.on('console',message=>{if(message.text().includes('Content Security Policy'))cspErrors.push(message.text());});
  const heading=text=>page.getByRole('heading',{name:text,exact:true});
  const fill=async(label,value)=>page.getByRole(label==='Search captures'?'searchbox':'textbox',{name:label,exact:true}).fill(value);
  await page.goto(origin+'/collector');await heading('Image collection').waitFor();
  await page.getByRole('button',{name:'Edit capture: The Tea Counter',exact:true}).waitFor();
  await page.locator('.capture-thumbnail img').first().evaluate(image=>image.decode());
  await page.screenshot({path:join(output,'collection-desktop.png'),fullPage:true});
  assert.equal(await page.locator('.capture-card').count(),6);
  await page.getByRole('button',{name:'Needs photo 1',exact:true}).click();assert.equal(await page.locator('.capture-card').count(),1);
  await page.getByRole('button',{name:'Unmapped 3',exact:true}).click();assert.equal(await page.locator('.capture-card').count(),3);
  await page.getByRole('button',{name:'All captures 6',exact:true}).click();
  await fill('Search captures','Tea');assert.equal(await page.locator('.capture-card').count(),1);
  await fill('Search captures','nothing-matches');await heading('No captures to show').waitFor();
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  await page.getByLabel('Sort captures').selectOption('name');assert.match(await page.locator('.capture-card').first().innerText(),/Arcade Books/);
  await page.getByRole('button',{name:'New capture',exact:true}).click();await heading('New capture').waitFor();
  assert.equal(await page.getByRole('combobox',{name:'Road',exact:true}).isVisible(),false);
  await page.screenshot({path:join(output,'capture-desktop.png'),fullPage:true});
  await fill('Storefront name','Browser test capture');await fill('Market or shopping area','Central Market');
  await page.getByRole('button',{name:'Save capture',exact:true}).click();await page.getByText('Add a storefront photo before saving.').waitFor();
  await page.getByLabel('Storefront photo file').setInputFiles({name:'bad.txt',mimeType:'text/plain',buffer:Buffer.from('not an image')});
  await page.getByText('Choose a JPG or PNG image.').waitFor();
  await page.getByLabel('Storefront photo file').setInputFiles({name:'broken.png',mimeType:'image/png',buffer:Buffer.from('not an image')});
  await page.getByText('This file could not be opened as an image. Choose another photo.').waitFor();
  await page.getByLabel('Storefront photo file').setInputFiles(join(root,'datasets','demo-market','tea-counter.png'));
  await page.locator('.file-details').waitFor();assert.equal(await page.getByRole('button',{name:'Save capture',exact:true}).isEnabled(),true);
  // Crop the chosen photo: nothing to apply until the frame changes, then a square, a corner drag and a key nudge.
  await page.getByRole('button',{name:'Crop photo',exact:true}).click();
  const cropper=page.getByRole('dialog',{name:'Crop photo'});await cropper.waitFor();
  assert.equal(await cropper.getByRole('button',{name:'Apply crop'}).isDisabled(),true);
  await cropper.getByRole('button',{name:'Square',exact:true}).click();
  const cropSize=async()=>(await cropper.locator('.crop-size').innerText()).match(/^(\d+) × (\d+) px/).slice(1).map(Number);
  const square=await cropSize();assert.equal(square[0],square[1]);
  const corner=await cropper.locator('.crop-handle.se').boundingBox();
  await page.mouse.move(corner.x+corner.width/2,corner.y+corner.height/2);await page.mouse.down();
  await page.mouse.move(corner.x+corner.width/2-60,corner.y+corner.height/2-60,{steps:4});await page.mouse.up();
  const smaller=await cropSize();assert.ok(smaller[0]<square[0]&&smaller[0]===smaller[1],'A locked shape stays square while resizing');
  const before=await cropper.locator('.crop-box').boundingBox();
  await cropper.locator('.crop-box').focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');
  assert.ok((await cropper.locator('.crop-box').boundingBox()).x>before.x);
  assert.deepEqual(await cropSize(),smaller);
  await page.screenshot({path:join(output,'capture-crop.png')});
  await cropper.getByRole('button',{name:'Apply crop'}).click();
  await page.getByText('tea-counter-cropped.png').waitFor();assert.equal(await page.getByRole('dialog').count(),0);
  assert.ok((await page.locator('.file-details').innerText()).includes(smaller[0]+' × '+smaller[1]+' px'));
  await page.getByRole('button',{name:/Map placement/}).click();await page.getByRole('combobox',{name:'Road',exact:true}).selectOption('road-demo');
  await page.getByRole('button',{name:/Map placement/}).click();await page.getByRole('button',{name:'Save capture',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:/Map placement/}).getAttribute('aria-expanded'),'true');
  await page.getByRole('combobox',{name:'Side, facing the end landmark',exact:true}).selectOption('right');
  await page.getByLabel('Offset from start (m)',{exact:true}).fill('20');await page.getByLabel('Frontage width (m)',{exact:true}).fill('8');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();await page.getByRole('dialog').waitFor();
  assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Keep editing');
  await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').count(),0);
  failSave=true;await page.getByRole('button',{name:'Save capture',exact:true}).click();await page.getByText(/Your changes are still here/).waitFor();
  assert.equal(await page.getByRole('textbox',{name:'Storefront name',exact:true}).inputValue(),'Browser test capture');
  await page.screenshot({path:join(output,'capture-filled.png'),fullPage:true});
  await page.getByRole('button',{name:'Save capture',exact:true}).click();await heading('Image collection').waitFor();
  assert.equal(writes.at(-1).body.market,'Demo Arcade Market');assert.deepEqual(writes.at(-1).body.placement,{roadId:'road-demo',side:'right',offsetM:20,frontageM:8});assert.ok(writes.at(-1).body.photo.length>100);
  const uploaded=await sharp(Buffer.from(writes.at(-1).body.photo,'base64')).metadata();
  assert.equal(uploaded.format,'png');assert.equal(uploaded.width,uploaded.height);assert.ok(uploaded.width<700,'The cropped photo is what gets saved');
  await page.getByRole('button',{name:'Edit capture: Browser test capture',exact:true}).click();await heading('Edit capture').waitFor();
  // A saved photo can be opened for cropping too. Cancelling leaves it untouched.
  await page.getByRole('button',{name:'Crop photo',exact:true}).click();
  const saved=page.getByRole('dialog',{name:'Crop photo'});await saved.waitFor();
  await saved.getByRole('button',{name:'Landscape 4:3',exact:true}).click();
  await saved.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await page.getByRole('dialog').count(),0);
  assert.equal(await page.locator('.file-details').count(),0);
  await fill('Storefront name','Updated browser capture');await page.getByRole('button',{name:'Save changes',exact:true}).click();await heading('Image collection').waitFor();
  assert.equal(writes.at(-1).method,'PUT');assert.equal(writes.at(-1).body.photo,'');assert.equal(writes.at(-1).body.placement.roadId,'road-demo');
  await page.getByRole('button',{name:'Edit capture: Updated browser capture',exact:true}).click();await page.getByRole('button',{name:'Archive capture',exact:true}).click();
  await page.getByRole('button',{name:'Keep capture',exact:true}).click();assert.equal(rows.some(row=>row.name==='Updated browser capture'),true);
  await page.getByRole('button',{name:'Archive capture',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Archive capture',exact:true}).click();await heading('Image collection').waitFor();
  assert.equal(rows.some(row=>row.name==='Updated browser capture'),false);
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(output,'collection-mobile.png'),fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.getByRole('button',{name:'Open navigation',exact:true}).click();await page.getByRole('link',{name:'New capture',exact:true}).click();await heading('New capture').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:join(output,'capture-mobile.png'),fullPage:true});
  await page.setViewportSize({width:320,height:740});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.setViewportSize({width:390,height:844});
  await page.getByLabel('Storefront photo file').setInputFiles(join(root,'datasets','demo-market','paper-house.png'));await page.locator('.file-details').waitFor();
  await fill('Storefront name','Mobile test');await fill('Market or shopping area','Central Market');await page.getByRole('button',{name:'Save capture',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Mobile test'}).waitFor();assert.equal(await page.getByRole('textbox',{name:'Storefront name',exact:true}).inputValue(),'');
  assert.equal(await page.getByRole('textbox',{name:'Market or shopping area',exact:true}).inputValue(),'Central Market');
  await page.getByRole('link',{name:'View collection',exact:true}).click();await heading('Image collection').waitFor();
  failList=true;await page.reload();await page.getByText('Collection temporarily unavailable.').waitFor();await page.getByRole('button',{name:'Try again',exact:true}).click();await page.getByRole('button',{name:'Edit capture: Mobile test',exact:true}).waitFor();
  role='admin';await page.setViewportSize({width:1440,height:1080});await page.goto(origin+'/admin/catalog');await heading('Image collection').waitFor();await page.locator('.capture-owner').first().waitFor();
  assert.equal(await page.locator('.capture-owner').first().innerText(),'collector@example.test');
  rows=[];await page.reload();await heading('Your collection starts here').waitFor();await page.getByRole('button',{name:'Create first capture',exact:true}).click();await heading('New capture').waitFor();
  assert.deepEqual(runtimeErrors,[]);assert.deepEqual(cspErrors,[]);
  console.log('Dashboard browser checks passed: gallery, filtering, upload validation, save/retry, edits, mapping, archive, mobile, empty/error states, and admin access.');
  console.log('Screenshots: '+output);
} catch(error) {
  if(page){await page.screenshot({path:join(output,'failure.png'),fullPage:true}).catch(()=>{});console.error(await page.locator('main').ariaSnapshot().catch(()=>''));}
  throw error;
} finally {await browser?.close();await new Promise(resolve=>server.close(resolve));}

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
app.get('/api/storefronts',(_req,res)=>{if(failList){failList=false;return res.status(503).json({error:'Collection temporarily unavailable.'});}
  const {q='',filter='all',sort='newest',limit='24',cursor='0',road:onRoad}=_req.query,start=Number(cursor);
  if(onRoad)return res.json({items:rows.filter(row=>row.road_id===onRoad)});
  const keep={all:()=>true,photo:row=>!row.mime,unmapped:row=>!row.road_id};
  const found=rows.filter(row=>keep[filter](row)&&(row.name+' '+row.market).toLowerCase().includes(q.toLowerCase()))
    .sort((a,b)=>sort==='name'?a.name.localeCompare(b.name):sort==='oldest'?a.created.localeCompare(b.created):b.created.localeCompare(a.created));
  const end=start+Number(limit);
  res.json({items:found.slice(start,end),nextCursor:end<found.length?String(end):null,
    ...(start?{}:{counts:Object.fromEntries(Object.entries(keep).map(([key,test])=>[key,rows.filter(test).length]))})});
});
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
  const fill=async(label,value)=>page.getByRole(label==='Search shops'?'searchbox':'textbox',{name:label,exact:true}).fill(value);
  // The server answers each search, filter and sort, so give the gallery a moment to follow.
  const cards=async count=>{
    for(let i=0;i<50 && await page.locator('.capture-card').count()!==count;i++)await page.waitForTimeout(100);
    assert.equal(await page.locator('.capture-card').count(),count);
  };
  await page.goto(origin+'/collector');await heading('Image collection').waitFor();
  await page.getByRole('button',{name:'Edit shop: The Tea Counter',exact:true}).waitFor();
  await page.locator('.capture-thumbnail img').first().evaluate(image=>image.decode());
  await page.screenshot({path:join(output,'collection-desktop.png'),fullPage:true});
  assert.equal(await page.locator('.capture-card').count(),6);
  await page.getByRole('button',{name:'Needs photo 1',exact:true}).click();await cards(1);
  await page.getByRole('button',{name:'Not on the map 3',exact:true}).click();await cards(3);
  await page.getByRole('button',{name:'All shops 6',exact:true}).click();
  await cards(6);await fill('Search shops','Tea');await cards(1);
  await fill('Search shops','nothing-matches');await heading('No shops to show').waitFor();
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  await page.getByLabel('Sort shops').selectOption('name');await page.locator('.capture-card').first().filter({hasText:'Arcade Books'}).waitFor();await cards(6);
  await page.getByRole('button',{name:'Add a shop',exact:true}).click();await heading('Add a shop').waitFor();
  const press=name=>page.getByRole('button',{name,exact:true}).click();
  const step=title=>page.locator('.form-steps [aria-current=step]').filter({hasText:title}).waitFor();
  await step('Photo');assert.equal(await page.getByRole('textbox',{name:'Shop name',exact:true}).isVisible(),false);
  await page.screenshot({path:join(output,'capture-desktop.png'),fullPage:true});
  // No step can be passed before it is complete, from the button or from the step list.
  await press('Continue');await page.getByText('Add a photo of the shop first.').waitFor();
  await page.locator('.form-steps button').nth(2).click();await step('Photo');
  await page.getByLabel('Shop photo file').setInputFiles({name:'bad.txt',mimeType:'text/plain',buffer:Buffer.from('not an image')});
  await page.getByText('Choose a JPG or PNG image.').waitFor();
  await page.getByLabel('Shop photo file').setInputFiles({name:'broken.png',mimeType:'image/png',buffer:Buffer.from('not an image')});
  await page.getByText('This file could not be opened as an image. Choose another photo.').waitFor();
  await page.getByLabel('Shop photo file').setInputFiles(join(root,'datasets','demo-market','tea-counter.png'));
  await page.locator('.file-details').waitFor();await page.getByText(/This photo is small/).waitFor();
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
  await press('Continue');await step('Shop details');
  await press('Continue');await step('Shop details');assert.equal(await page.evaluate(()=>document.activeElement.name),'name');
  await page.screenshot({path:join(output,'capture-details.png'),fullPage:true});
  await fill('Shop name','Browser test capture');await page.getByRole('combobox',{name:'Market or shopping area'}).fill('Central Market');
  await page.keyboard.press('Enter');await step('Place on the road');
  await page.getByRole('button',{name:'Save without a road',exact:true}).waitFor();
  await page.getByRole('combobox',{name:'Road',exact:true}).selectOption('road-demo');
  await press('Save shop');assert.equal(await page.evaluate(()=>document.activeElement.name),'side');assert.equal(writes.length,0);
  // The next free place on the chosen side is filled in, overlaps and overruns are pointed out.
  const distance=page.getByLabel('Distance from Clock tower (m)',{exact:true}),width=page.getByLabel('Width of the shop front (m)',{exact:true});
  await page.getByRole('radio',{name:'Left',exact:true}).check();assert.equal(await distance.inputValue(),'28');
  await width.fill('8');assert.equal(await page.locator('.placement-warning').count(),0);
  await distance.fill('22');await page.getByText(/This overlaps Copper Works/).waitFor();
  await distance.fill('95');await page.getByText(/goes past the end/).waitFor();
  await press('Save shop');assert.equal(writes.length,0);
  await page.getByRole('radio',{name:'Right',exact:true}).check();assert.equal(await distance.inputValue(),'95');
  await distance.fill('20');assert.equal(await page.locator('.placement-warning').count(),0);
  assert.equal(await page.locator('.road-shop.is-current').count(),1);assert.equal(await page.locator('.road-lane[data-side=left] .road-shop').count(),3);
  // Going back keeps everything.
  await press('Back');await step('Shop details');assert.equal(await page.getByRole('combobox',{name:'Market or shopping area'}).inputValue(),'Demo Arcade Market');
  await press('Continue');await step('Place on the road');assert.equal(await distance.inputValue(),'20');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();await page.getByRole('dialog').waitFor();
  assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Keep editing');
  await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').count(),0);
  failSave=true;await press('Save shop');await page.getByText(/Your changes are still here/).waitFor();
  await page.screenshot({path:join(output,'capture-filled.png'),fullPage:true});
  await press('Save shop');await heading('Browser test capture is saved').waitFor();await page.screenshot({path:join(output,'capture-saved.png'),fullPage:true});
  assert.equal(writes.at(-1).body.market,'Demo Arcade Market');assert.deepEqual(writes.at(-1).body.placement,{roadId:'road-demo',side:'right',offsetM:20,frontageM:8});assert.ok(writes.at(-1).body.photo.length>100);
  const uploaded=await sharp(Buffer.from(writes.at(-1).body.photo,'base64')).metadata();
  assert.equal(uploaded.format,'png');assert.equal(uploaded.width,uploaded.height);assert.ok(uploaded.width<700,'The cropped photo is what gets saved');
  // The next shop carries on along the same road and side.
  await press('Add the next shop on this road');await step('Photo');
  await page.getByLabel('Shop photo file').setInputFiles(join(root,'datasets','demo-market','cloth-room.png'));await page.locator('.file-details').waitFor();
  await press('Continue');await fill('Shop name','Next door');await press('Continue');await step('Place on the road');
  await page.waitForFunction(()=>document.querySelector('[name=offsetM]')?.value==='28');
  assert.equal(await page.getByRole('radio',{name:'Right',exact:true}).isChecked(),true);
  await page.getByRole('combobox',{name:'Road',exact:true}).selectOption('');await press('Save without a road');
  await heading('Next door is saved').waitFor();assert.equal(writes.at(-1).body.placement,null);
  await press('Place it on a road');await heading('Edit shop').waitFor();await step('Place on the road');
  await press('Cancel');await heading('Image collection').waitFor();assert.equal(new URL(page.url()).pathname,'/collector');rows=rows.filter(row=>row.name!=='Next door');
  await page.reload();
  await page.getByRole('button',{name:'Edit shop: Browser test capture',exact:true}).click();await heading('Edit shop').waitFor();await step('Photo');
  // A saved photo can be opened for cropping too. Cancelling leaves it untouched.
  await page.getByRole('button',{name:'Crop photo',exact:true}).click();
  const saved=page.getByRole('dialog',{name:'Crop photo'});await saved.waitFor();
  await saved.getByRole('button',{name:'Landscape 4:3',exact:true}).click();
  await saved.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await page.getByRole('dialog').count(),0);
  assert.equal(await page.locator('.file-details').count(),0);
  await page.locator('.form-steps button').nth(1).click();await fill('Shop name','Updated browser capture');await page.getByRole('button',{name:'Save changes',exact:true}).click();await heading('Image collection').waitFor();
  assert.equal(writes.at(-1).method,'PUT');assert.equal(writes.at(-1).body.photo,'');assert.equal(writes.at(-1).body.placement.roadId,'road-demo');
  await page.getByRole('button',{name:'Edit shop: Updated browser capture',exact:true}).click();await page.getByRole('button',{name:'Archive shop',exact:true}).click();
  await page.getByRole('button',{name:'Keep shop',exact:true}).click();assert.equal(rows.some(row=>row.name==='Updated browser capture'),true);
  await page.getByRole('button',{name:'Archive shop',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Archive shop',exact:true}).click();await heading('Image collection').waitFor();
  assert.equal(rows.some(row=>row.name==='Updated browser capture'),false);
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(output,'collection-mobile.png'),fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.getByRole('button',{name:'Open navigation',exact:true}).click();await page.getByRole('link',{name:'Add a shop',exact:true}).click();await heading('Add a shop').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:join(output,'capture-mobile.png'),fullPage:true});
  await page.setViewportSize({width:320,height:740});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.setViewportSize({width:390,height:844});
  await page.getByLabel('Shop photo file').setInputFiles(join(root,'datasets','demo-market','paper-house.png'));await page.locator('.file-details').waitFor();
  await press('Continue');await fill('Shop name','Mobile test');await page.getByRole('combobox',{name:'Market or shopping area'}).fill('Central Market');await press('Continue');
  await page.getByRole('combobox',{name:'Road',exact:true}).selectOption('road-demo');await page.getByRole('radio',{name:'Left',exact:true}).check();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:join(output,'capture-place-mobile.png'),fullPage:true});
  await page.getByRole('combobox',{name:'Road',exact:true}).selectOption('');await press('Save without a road');
  await heading('Mobile test is saved').waitFor();await press('Add another shop');await step('Photo');
  assert.equal(await page.locator('input[name=name]').inputValue(),'');assert.equal(await page.locator('input[name=market]').inputValue(),'Demo Arcade Market');
  await page.goto(origin+'/collector/new');
  await page.goto(origin+'/collector');await heading('Image collection').waitFor();
  failList=true;await page.reload();await page.getByText('Collection temporarily unavailable.').waitFor();await page.getByRole('button',{name:'Try again',exact:true}).click();await page.getByRole('button',{name:'Edit shop: Mobile test',exact:true}).waitFor();
  role='admin';await page.setViewportSize({width:1440,height:1080});await page.goto(origin+'/admin/catalog');await heading('Image collection').waitFor();await page.locator('.capture-owner').first().waitFor();
  assert.equal(await page.locator('.capture-owner').first().innerText(),'collector@example.test');
  const kept=rows;rows=Array.from({length:30},(_,i)=>({...kept[0],id:'many-'+i,name:'Shop '+String(i).padStart(2,'0')}));
  await page.reload();await cards(24);await page.getByText('Showing 24 of 30',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Show more shops',exact:true}).click();await cards(30);
  assert.equal(await page.getByRole('button',{name:'Show more shops',exact:true}).count(),0);
  rows=[];await page.reload();await heading('Your collection starts here').waitFor();await page.getByRole('button',{name:'Add the first shop',exact:true}).click();await heading('Add a shop').waitFor();
  // An administrator adds a shop, then opens the road it was placed on.
  assert.equal(await page.locator('.sidebar [aria-current=page]').innerText(),'Add a shop');
  rows=[];await page.getByLabel('Shop photo file').setInputFiles(join(root,'datasets','demo-market','paper-house.png'));await page.locator('.file-details').waitFor();
  await press('Continue');await fill('Shop name','Admin shop');await page.getByRole('combobox',{name:'Market or shopping area'}).fill('Anywhere');await press('Continue');
  await page.getByRole('combobox',{name:'Road',exact:true}).selectOption('road-demo');await page.getByRole('radio',{name:'Left',exact:true}).check();
  await width.fill('6');assert.equal(await distance.inputValue(),'0');await press('Save shop');await heading('Admin shop is saved').waitFor();
  assert.equal(await page.getByRole('link',{name:'See the road map',exact:true}).getAttribute('href'),'/admin/road-map?road=collection:road-demo');
  await page.goto(origin+'/admin/catalog');await page.getByText('All placed').waitFor();await page.screenshot({path:join(output,'collection-admin.png'),fullPage:true});
  assert.deepEqual(runtimeErrors,[]);assert.deepEqual(cspErrors,[]);
  console.log('Dashboard browser checks passed: gallery, filtering, upload validation, save/retry, edits, mapping, archive, mobile, empty/error states, and admin access.');
  console.log('Screenshots: '+output);
} catch(error) {
  if(page){await page.screenshot({path:join(output,'failure.png'),fullPage:true}).catch(()=>{});console.error(await page.locator('main').ariaSnapshot().catch(()=>''));}
  throw error;
} finally {await browser?.close();await new Promise(resolve=>server.close(resolve));}

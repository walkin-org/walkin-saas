// Browser check of the administrator road map preview with a stubbed API. No AWS or database.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {existsSync,mkdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import express from 'express';
import sharp from 'sharp';
import {buildClient} from '../client-build.js';
import {registerPages} from '../routes/page-loading.js';
import {securityHeaders} from '../middlewares/http.js';
import {present} from '../platform/strip/cache.js';
import {variants} from '../platform/strip/quality.js';
import {sha} from '../platform/strip/storage.js';

await buildClient();
const roadId=randomUUID(),draftId=randomUUID();
const road={id:roadId,name:'Main Bazaar Road',lengthM:220,startLabel:'Clock tower',endLabel:'Bus stand'};
const sides={left:[],right:[]};
const files=new Map(),sizes=[];
for(const asset of ['tea-counter','cloth-room','copper-works','paper-house']){
  const bytes=await sharp('datasets/demo-market/'+asset+'.png').resize(1200,1500,{fit:'cover'}).flatten().jpeg({quality:88}).toBuffer();
  const outputs=await variants({sha256:sha(bytes),byte_size:bytes.length},bytes,[]);
  sizes.push(Object.fromEntries(outputs.map(v=>[v.name,v.bytes])));
}
const names={left:['A K Garments','Kawa Electronics','Cane & Colour','Sri Lakshmi Silk and Saree Emporium','Paper House','Tea Counter','Copper Works'],
  right:['Deena Jewellery','Filter Coffee House','Malli Flower Stall','Cloth Room','Brass Lamp']};
for(const side of ['left','right'])names[side].forEach((name,i)=>{
  const capture_id=randomUUID(),images=sizes[files.size%sizes.length];
  files.set(capture_id,images);
  sides[side].push(present({road_id:roadId,version:3,road_side:side,position:i+1,frontage_id:randomUUID(),capture_id,
    shop_id:randomUUID(),floor_label:i===2&&side==='left'?'1st floor':'',unit_label:'',name,offset_m:(side==='left'?30:40)+i*28,frontage_m:null,
    image_bytes:Object.fromEntries(Object.entries(images).map(([k,b])=>[k,b.length]))}));
});
const stripRequests=[];
const app=express();
app.use(securityHeaders);
app.get('/api/me',(_req,res)=>res.json({id:randomUUID(),email:'admin@example.test',role:'admin',temporary:false}));
app.get('/api/v1/admin/survey-roads',(_req,res)=>res.json({data:[
  {...road,stripVersion:3,roadSide:'left'},{...road,stripVersion:3,roadSide:'right'},
  {id:draftId,name:'Temple Lane',lengthM:90,startLabel:'Gate',endLabel:'Tank',stripVersion:0}]}));
// One road mapped under Image collection: two shops on the left, one on the right without a photo.
const oldRoad=randomUUID(),oldShops=[
  {id:randomUUID(),name:'Corner Bakery',road_id:oldRoad,road_side:'left',offset_m:55,mime:'image/png',archived:0},
  {id:randomUUID(),name:'Old Book Stall',road_id:oldRoad,road_side:'left',offset_m:12,mime:'image/png',archived:0},
  {id:randomUUID(),name:'Key Maker',road_id:oldRoad,road_side:'right',offset_m:20,mime:null,archived:0},
  {id:randomUUID(),name:'Closed Shop',road_id:oldRoad,road_side:'right',offset_m:30,mime:'image/png',archived:1},
  {id:randomUUID(),name:'Unmapped',road_id:null,road_side:null,offset_m:null,mime:'image/png',archived:0}];
app.get('/api/roads',(_req,res)=>res.json([{id:oldRoad,market:'Old Town',area_type:'business_market',name:'Station Road',start_label:'Station',end_label:'Clock tower',length_m:80}]));
app.get('/api/storefronts',(req,res)=>res.json({items:oldShops.filter(shop=>shop.road_id===req.query.road)}));
const wide=await sharp(sizes[0].tile).resize(900,420,{fit:'cover',position:'top'}).webp().toBuffer();
app.get('/api/storefronts/:id/photo',(_req,res)=>res.type('image/webp').send(wide));
// Two shops per side per page, so the page has to follow nextPage and pass the version back.
app.get('/api/v1/roads/:id/strip',(req,res)=>{
  if(req.params.id!==roadId)return res.status(404).json({error:{code:'not_found',message:'Record not found.'}});
  const page=Number(req.query.page??0),limit=2;
  stripRequests.push(req.query);
  if(page&&req.query.version!=='3')return res.status(409).json({error:{code:'conflict',message:'Strip version changed.'}});
  const slice=side=>sides[side].slice(page*limit,(page+1)*limit);
  const more=['left','right'].some(side=>sides[side].length>(page+1)*limit);
  res.json({data:{road,version:3,left:slice('left'),right:slice('right'),nextPage:more?page+1:null}});
});
app.get('/api/v1/strip-images/:id/:size',(req,res)=>{
  const photo=files.get(req.params.id)?.[req.params.size];
  if(!photo)return res.sendStatus(404);
  res.set('Cache-Control','private, no-store').type('image/webp').send(photo);
});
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
  const errors=[],photos=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  page.on('request',request=>{if(request.url().includes('/strip-images/'))photos.push(request.url());});

  await page.goto(base+'/admin/road-map');
  await page.getByRole('heading',{name:'Road map',level:1}).waitFor();
  await page.locator('.roadmap-tile img:not([data-size=placeholder])').first().waitFor();
  // The first published road is chosen, every page is read, and the address is shareable.
  assert.equal(await page.locator('.roadmap-tile').count(),12);
  assert.equal(await page.getByRole('combobox',{name:'Road'}).inputValue(),roadId);
  assert.ok(page.url().endsWith('?road='+roadId));
  assert.ok(stripRequests.length>=4&&stripRequests.slice(1).every(q=>q.version==='3'));
  assert.match(await page.locator('.roadmap-summary').innerText(),/220 m · 7 left · 5 right · version 3/);
  // Walking order runs bottom to top: the first shop is the lowest tile and the nearest to the start.
  const layout=await page.evaluate(()=>['left','right'].map(side=>[...document.querySelectorAll('.roadmap-tile[data-side='+side+']')]
    .map(el=>({top:el.getBoundingClientRect().top,label:el.querySelector('b').textContent,distance:el.querySelector('.roadmap-distance').textContent}))));
  for(const tiles of layout){
    assert.ok(tiles.every((tile,i)=>!i||tile.top<tiles[i-1].top),'Later shops must sit above earlier ones');
    assert.ok(tiles.every((tile,i)=>!i||parseInt(tile.distance)>parseInt(tiles[i-1].distance)));
  }
  assert.deepEqual([layout[0][0].label,layout[0][0].distance,layout[1][0].label],['L1','30 m','R1']);
  const bottoms=await page.evaluate(()=>['left','right'].map(side=>Math.round(document.querySelector('.roadmap-tile[data-side='+side+']').getBoundingClientRect().bottom)));
  assert.equal(bottoms[0],bottoms[1],'Both sides start level at the start of the road');
  assert.equal(photos.some(url=>url.endsWith('/full')),false);
  await page.screenshot({path:'.tmp/ui/road-map-phone.png',fullPage:true});

  await page.getByRole('button',{name:'Wide'}).click();
  await page.waitForLoadState('networkidle');
  await page.screenshot({path:'.tmp/ui/road-map-wide.png',fullPage:true});

  await page.getByRole('button',{name:'Enlarge L1 A K Garments'}).click();
  await page.locator('.strip-detail img[data-size=full]').waitFor();
  assert.equal(photos.filter(url=>url.endsWith('/full')).length,1);
  await page.screenshot({path:'.tmp/ui/road-map-photo.png'});
  await page.getByRole('button',{name:'Close'}).click();

  await page.getByRole('combobox',{name:'Road'}).selectOption(draftId);
  await page.getByText('no published side yet').waitFor();
  assert.equal(await page.locator('.roadmap-tile').count(),0);
  await page.getByRole('combobox',{name:'Road'}).selectOption('collection:'+oldRoad);
  await page.locator('.roadmap-tile img').first().waitFor();
  assert.match(await page.locator('.roadmap-summary').innerText(),/Station Road · Old Town · 80 m · 2 left · 1 right · from Image collection, shown to members/);
  assert.deepEqual(await page.locator('.roadmap-tile').evaluateAll(list=>list.map(el=>el.querySelector('.roadmap-name').textContent.trim()+' '+el.querySelector('.roadmap-distance').textContent)),
    ['L1 Old Book Stall 12 m','L2 Corner Bakery 55 m','R1 Key Maker 20 m']);
  assert.equal(await page.getByText('No photo').count(),1);
  // Photos are turned to face the road and shown whole: the turned picture fills its tile exactly.
  const shapes=await page.locator('.roadmap-tile.turned').evaluateAll(list=>Promise.all(list.map(async tile=>{
    const img=tile.querySelector('img');await img.decode();
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const box=img.getBoundingClientRect(),frame=tile.getBoundingClientRect();
    return {side:tile.dataset.side,transform:img.style.transform,drawn:box.height/box.width,natural:img.naturalWidth/img.naturalHeight,
      fills:Math.abs(frame.height-box.height)<1.5&&Math.abs(frame.width-box.width)<1.5};
  })));
  assert.equal(shapes.length,2);
  for(const shape of shapes){
    assert.ok(shape.fills&&Math.abs(shape.drawn-shape.natural)<0.03,'A turned photo must fill its tile without cropping');
    assert.ok(shape.transform.endsWith(shape.side==='left'?'rotate(-90deg)':'rotate(90deg)'));
  }
  await page.screenshot({path:'.tmp/ui/road-map-collection.png',fullPage:true});
  assert.deepEqual(errors.filter(e=>!e.includes('404')),[]);
  console.log('Road map preview passed: 12 tiles, '+stripRequests.length+' strip requests, '+photos.length+' image requests.');
}finally{
  await browser?.close();
  server.close();
}

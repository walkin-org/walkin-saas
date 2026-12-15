// Isolated browser measurement using the real bundle and encoder. No AWS or database.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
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
const roadId=randomUUID();
const data={version:1,nextPage:null,road:{id:roadId,name:'Test lane',lengthM:120,startLabel:'Square',endLabel:'Market'},left:[],right:[]};
const files=new Map();
const sizes=[];
let seed=17;
for(const asset of ['tea-counter','cloth-room','copper-works','paper-house']){
  const pixels=await sharp('datasets/demo-market/'+asset+'.png').resize(1600,1200).flatten().removeAlpha().toColourspace('srgb').raw().toBuffer();
  // Add repeatable detail to the flat demo art so the transfer test includes harder-to-compress images.
  for(let i=0;i<pixels.length;i+=3){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const noise=((seed>>>24)-128)/3;
    for(let k=i;k<i+3;k++)pixels[k]=Math.min(255,Math.max(0,pixels[k]+noise));
  }
  const bytes=await sharp(pixels,{raw:{width:1600,height:1200,channels:3}}).jpeg({quality:90}).toBuffer();
  const outputs=await variants({sha256:sha(bytes),byte_size:bytes.length},bytes,[{x:0.15,y:0.1,w:0.1,h:0.15}]);
  sizes.push(Object.fromEntries(outputs.map(v=>[v.name,v.bytes])));
}
for(const side of ['left','right'])for(let i=0;i<6;i++){
  const capture_id=randomUUID();
  const images=sizes[files.size%sizes.length];
  files.set(capture_id,images);
  data[side].push(present({road_id:roadId,version:1,road_side:side,position:i+1,frontage_id:randomUUID(),capture_id,
    shop_id:randomUUID(),floor_label:'',unit_label:'',name:'Shop '+(i+1),offset_m:i*10,frontage_m:null,
    image_bytes:Object.fromEntries(Object.entries(images).map(([k,b])=>[k,b.length]))}));
}
const app=express();
app.use(securityHeaders);
app.get('/api/v1/roads/:id/strip',(_req,res)=>res.set('Cache-Control','private, no-store').json({data}));
app.get('/api/v1/strip-images/:id/:size',(req,res)=>{
  const photo=files.get(req.params.id)?.[req.params.size];
  if(!photo)return res.sendStatus(404);
  const send=()=>res.set('Cache-Control','private, no-store').type('image/webp').send(photo);
  if(req.params.size==='placeholder')send();
  else setTimeout(send,150);
});
await registerPages(app);
app.use(express.static('public'));
const server=app.listen(0,'127.0.0.1');
await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
  const executablePath=process.env.WALKIN_BROWSER_PATH||['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
  for(const saveData of [false,true]){
    const page=await browser.newPage({viewport:{width:390,height:810},deviceScaleFactor:2});
    const photos=[],errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',request=>{
      if(request.url().includes('/strip-images/'))photos.push(request.url());
    });
    await page.addInitScript(saveData=>{
      const connection=Object.assign(new EventTarget(),{effectiveType:'4g',saveData});
      Object.defineProperty(navigator,'connection',{value:connection});
    },saveData);
    await page.goto(base+'/strip/'+roadId);
    await page.locator('.strip-photo').first().waitFor();
    await page.waitForLoadState('networkidle');
    const metrics=await page.evaluate(()=>{
      const resources=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')]
        .filter(r=>r.name.startsWith(location.origin));
      const total=entries=>entries.reduce((sum,r)=>sum+r.transferSize,0);
      const visible=[...document.querySelectorAll('.strip-photo')].filter(el=>{
        const {top,bottom}=el.getBoundingClientRect();
        return bottom>0&&top<innerHeight;
      });
      return {transfer:total(resources),images:total(resources.filter(r=>r.name.includes('/strip-images/'))),
        cards:visible.map(el=>({id:el.dataset.capture,size:el.querySelector('img')?.dataset.size}))};
    });
    assert.ok(metrics.cards.length>=4&&metrics.cards.length<files.size);
    assert.ok(metrics.images>0&&metrics.transfer>metrics.images);
    assert.ok(metrics.cards.every(c=>saveData?c.size==='thumb':['small','thumb'].includes(c.size)));
    assert.ok(photos.every(url=>metrics.cards.some(c=>url.includes(c.id))));
    assert.equal(photos.some(url=>url.endsWith('/full')),false);
    assert.ok(metrics.transfer<600000,'Cold transfer '+metrics.transfer+' exceeds the budget');
    console.log((saveData?'Data saver':'Normal')+' · '+metrics.cards.length+' visible of 12 · '+metrics.images+' image bytes · '+metrics.transfer+' total bytes');
    await page.evaluate(()=>window.scrollBy(0,45));
    await page.waitForTimeout(550);
    const ahead=await page.evaluate(()=>[...document.querySelectorAll('.strip-photo')]
      .filter(el=>el.getBoundingClientRect().top>=innerHeight&&el.querySelector('img')).length);
    assert.equal(ahead,saveData?0:2);
    assert.equal(photos.some(url=>url.endsWith('/full')),false);
    assert.deepEqual(errors,[]);
    await page.close();
  }
}finally{
  await browser?.close();
  server.close();
}

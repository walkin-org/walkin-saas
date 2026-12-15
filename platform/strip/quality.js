import sharp from 'sharp';
import { reject } from '../validation.js';
import { confirm } from './storage.js';

const radians=Math.PI/180;
const xy=(a,b)=>[(b.longitude-a.longitude)*111195*Math.cos((a.latitude+b.latitude)*radians/2),
  (b.latitude-a.latitude)*111195];

// Distances are measured along the directed polyline, never along the end-to-end chord.
export function segments(points) {
  let length=0;
  const parts=points.slice(1).map((b,i)=>{
    const a=points[i], [x,y]=xy(a,b), size=Math.hypot(x,y), start=length;
    if(size<0.5 || size>5000) reject(422,'geometry','Consecutive anchors must be 0.5 to 5000 m apart.');
    length+=size;
    return {a,x,y,size,start};
  });
  if(length<1 || length>100000) reject(422,'geometry','Invalid road length.');
  return {parts,length};
}
export function project(points,point) {
  const options=segments(points).parts.map(({a,x,y,size,start})=>{
    const [dx,dy]=xy(a,point);
    const t=Math.max(0,Math.min(1,(x*dx+y*dy)/(size*size)));
    return {offset:start+t*size,distance:Math.hypot(dx-t*x,dy-t*y)};
  }).sort((a,b)=>a.distance-b.distance);
  const best=options[0];
  return {...best,ambiguous:options.some(p=>p.distance<=best.distance+point.accuracy_m && Math.abs(p.offset-best.offset)>10)};
}

const input=bytes=>sharp(bytes,{limitInputPixels:40000000,failOn:'warning'});
export async function inspect(c,bytes,points) {
  confirm(c,bytes);
  const meta=await input(bytes).metadata();
  if('image/'+meta.format!==c.mime || (meta.pages||1)!==1) throw Error('Invalid format');
  const pixels=await input(bytes).rotate().resize(256,256,{fit:'fill'}).flatten({background:'#fff'}).greyscale().raw().toBuffer();
  let sum=0,sq=0,n=0,lum=0,clipped=0;
  for(let i=0;i<pixels.length;i++){
    const v=pixels[i];
    lum+=v;
    if(v<5||v>250) clipped++;
    if(i<256||i>=pixels.length-256||i%256===0||i%256===255)continue;
    const l=4*v-pixels[i-1]-pixels[i+1]-pixels[i-256]-pixels[i+256];
    sum+=l;sq+=l*l;n++;
  }
  const mean=lum/pixels.length,clip=clipped/pixels.length;
  const variance=sq/n-(sum/n)**2;
  const small=await input(bytes).rotate().resize(9,8,{fit:'fill'}).flatten({background:'#fff'}).greyscale().raw().toBuffer();
  let bits=0n;
  for(let i=0;i<72;i++) if(i%9!==8) bits=(bits<<1n)|BigInt(small[i]>small[i+1]);
  const hash=bits.toString(16).padStart(16,'0');
  const p=c.latitude===null?null:project(points,c);
  const res=Math.min(meta.width,meta.height);
  const minSharpness=Number(process.env.STRIP_MIN_SHARPNESS||45);
  if(!Number.isFinite(minSharpness)||minSharpness<=0) throw Error('Invalid sharpness threshold');
  const range=15+Math.min(c.accuracy_m,25);
  const checks=[
    ['resolution',res>=1080?'pass':'fail',res,1080],
    ['sharpness',variance>=minSharpness?'pass':'fail',variance,minSharpness],
    ['exposure',mean<32||mean>228||clip>0.65?'fail':'pass',mean,32,{clip,max:228,maxClip:0.65}],
    ['location',!p||c.accuracy_m>25?'inconclusive':p.distance>range?'fail':p.ambiguous?'inconclusive':'pass',p?.distance??null,range]
  ];
  return {checks,hash,offset:p?.offset??null};
}
export function hamming(a,b) {
  return (BigInt('0x'+a)^BigInt('0x'+b)).toString(2).replaceAll('0','').length;
}

// Derive every size from the same reviewed pixels. Never upscale a narrow source.
export const imageProfiles = [
  {name:'placeholder',width:32,quality:32,target:2000},
  {name:'thumb',width:160,quality:50,target:15000},
  {name:'small',width:360,quality:68,target:40000},
  {name:'tile',width:720,quality:75,target:95000},
  {name:'full',width:1440,quality:82,target:300000}
];

async function encode(data,raw,{name,width,quality,target}){
  const resized=await sharp(data,{raw}).resize({width,withoutEnlargement:true}).raw().toBuffer({resolveWithObject:true});
  const {width:w,height:h,channels}=resized.info;
  const image=sharp(resized.data,{raw:{width:w,height:h,channels}});
  let bytes=await image.clone().webp({quality}).toBuffer();
  // A bounded second pass keeps detailed signs readable even on complex backgrounds.
  if(bytes.length>target){
    const adjusted=Math.max(Math.floor(quality*0.55),Math.floor(quality*target/bytes.length));
    const compact=await image.webp({quality:adjusted}).toBuffer();
    if(compact.length<bytes.length)bytes=compact;
  }
  return {name,bytes,width:w,height:h};
}

// Only a reviewer may confirm that no masks are needed. All sizes derive from the same sanitized pixels.
export async function variants(c,bytes,masks) {
  confirm(c,bytes);
  const {data,info}=await input(bytes).rotate().resize({width:1600,height:2000,fit:'inside',withoutEnlargement:true})
    .flatten({background:'#fff'}).removeAlpha().toColourspace('srgb').raw().toBuffer({resolveWithObject:true});
  const raw={width:info.width,height:info.height,channels:3};
  for(const {x,y,w,h} of masks){
    if(x+w>1.000001||y+h>1.000001) reject(422,'mask_bounds','Redaction is outside the photo.');
    const left=Math.floor(x*raw.width),top=Math.floor(y*raw.height);
    const width=Math.min(raw.width,Math.ceil((x+w)*raw.width))-left;
    const height=Math.min(raw.height,Math.ceil((y+h)*raw.height))-top;
    // Solid redaction prevents identification even for very small faces or plates.
    for(let row=top;row<top+height;row++) data.fill(50,(row*raw.width+left)*3,(row*raw.width+left+width)*3);
  }
  const result=[];
  for(const profile of imageProfiles)result.push(await encode(data,raw,profile));
  return result;
}
export async function preview(c,bytes) {
  confirm(c,bytes);
  const meta=await input(bytes).metadata();
  if('image/'+meta.format!==c.mime || (meta.pages||1)!==1)reject(422,'format','Invalid photo format.');
  return input(bytes).rotate().resize({width:1600,height:2000,fit:'inside',withoutEnlargement:true})
    .flatten({background:'#fff'}).webp({quality:90}).toBuffer();
}

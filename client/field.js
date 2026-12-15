import {api} from './api.js';

// Each stored file belongs to the signed-in collector. Only remove it after confirmation.
export async function queue(user,operation,value) {
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('walkin-field-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('pending',{keyPath:'key'});
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('pending','readwrite'),store=tx.objectStore('pending');
      const op=operation==='get'?store.getAll():operation==='add'?store.add({...value,user,key:user+':'+value.id}):store.delete(user+':'+value);
      tx.oncomplete=()=>resolve(operation==='get'?op.result.filter(v=>v.user===user).sort((a,b)=>a.sequence-b.sequence):null);
      tx.onabort=()=>reject(tx.error);
    });
  } finally {db.close();}
}
export async function metadata(file){
  if(!file||!file.size||file.size>10485760||!['image/jpeg','image/png'].includes(file.type))throw Error('Choose a PNG or JPEG up to 10 MiB.');
  const image=await createImageBitmap(file);
  const short=Math.min(image.width,image.height),pixels=image.width*image.height;
  image.close();
  if(short<1080||pixels>40000000)throw Error('Use at least 1080 pixels on both sides and at most 40 megapixels.');
  const raw=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  return {sha256:Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join(''),mime:file.type,byteSize:file.size};
}
export function locate(){
  return new Promise(resolve=>{
    if(!navigator.geolocation)return resolve({});
    navigator.geolocation.getCurrentPosition(({coords:c})=>resolve({
      latitude:c.latitude,longitude:c.longitude,accuracyM:c.accuracy
    }),()=>resolve({}),{enableHighAccuracy:true,timeout:8000,maximumAge:3000});
  });
}
export const field=(path,body)=>api('v1/collector/'+path,body?'POST':'GET',body).then(r=>r.data);
export async function sync(user,entries){
  for(const item of entries){
    const {start,shot,retake,file}=item;
    await field('sessions',start);
    const result=await field(retake?'captures/'+retake+'/retake':'sessions/'+start.id+'/captures',shot);
    if(result.upload){
      const {url,headers}=result.upload;
      const r=await fetch(url,{method:'PUT',headers,body:file,credentials:'same-origin',redirect:'error'});
      // A lost PUT response can mean the immutable original already exists. The API checks its checksum.
      if(!r.ok&&r.status!==412)throw Error('Photo upload failed. Your copy is still on this device.');
      await field('captures/'+shot.id+'/uploaded',{});
    }
    await queue(user,'remove',item.id);
  }
}

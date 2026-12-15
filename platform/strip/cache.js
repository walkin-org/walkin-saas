import {randomUUID,createPrivateKey} from 'node:crypto';
import {CloudFrontClient,CreateInvalidationCommand} from '@aws-sdk/client-cloudfront';
import {getSignedUrl} from '@aws-sdk/cloudfront-signer';
import {maxBytes,sha} from './storage.js';
import {imageProfiles} from './quality.js';
import {serialize} from '../validation.js';

const pageSize=60;
const prefix=job=>'strips/'+job.road_id+'/'+job.version+'/'+job.id+'/';
const file=(job,page)=>prefix(job)+'page-'+page;
const validKey=/^(?:strips\/[a-f0-9-]{36}\/\d+\/[a-f0-9-]{36}\/page-\d+|derivatives\/[a-f0-9-]{36}\/[a-f0-9-]{36}\/(?:placeholder|thumb|small|tile|full))$/;

// Only the API signs requests. Never send a distribution URL, cookie or signing key to the reader.
export function stripCache(store,env=process.env,{workerOnly=false,cloudfront,http=fetch}={}) {
  if(env.DATABASE_MODE==='local'){
    return {read:store.read,put:store.put,remove:store.remove,async invalidate(){}};
  }
  const distribution=env.STRIP_DISTRIBUTION_ID;
  if(!distribution)return null;
  if(!store.direct||!env.AWS_REGION||!(/^[A-Z0-9]+$/).test(distribution))throw Error('Invalid strip cache configuration.');
  const host=env.STRIP_CDN_DOMAIN,keyPairId=env.STRIP_KEY_ID;
  let privateKey;
  if(!workerOnly){
    if(!/^[a-z0-9]+\.cloudfront\.net$/.test(host||'')||!keyPairId||!env.STRIP_PRIVATE_KEY)
      throw Error('Set STRIP_CDN_DOMAIN, STRIP_KEY_ID and STRIP_PRIVATE_KEY for the API.');
    privateKey=env.STRIP_PRIVATE_KEY.replaceAll('\\n','\n');
    const key=createPrivateKey(privateKey);
    if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength!==2048)
      throw Error('Use the RSA 2048 private key paired with the distribution.');
  }
  return {
    put:store.put,remove:store.remove,
    async read(key){
      if(workerOnly||!validKey.test(key))throw Error('Invalid cache path');
      const url=getSignedUrl({url:'https://'+host+'/'+key,keyPairId,privateKey,algorithm:'SHA256',
        dateLessThan:new Date(Date.now()+30000)});
      const response=await http(url,{signal:AbortSignal.timeout(1800),redirect:'error'});
      const type=key.startsWith('strips/')?'application/json':'image/webp';
      const limit=type==='image/webp'?maxBytes:256*1024;
      if(!response.ok||response.headers.get('content-type')?.split(';')[0]!==type||
          Number(response.headers.get('content-length'))>limit){
        await response.body?.cancel();
        throw Error('Cache unavailable');
      }
      const buffers=[];
      let size=0;
      for await(const chunk of response.body){
        size+=chunk.length;
        if(size>limit)throw Error('Oversized cache entry');
        buffers.push(chunk);
      }
      return Buffer.concat(buffers);
    },
    async invalidate(path,reference){
      cloudfront??=new CloudFrontClient({region:'us-east-1'});
      await cloudfront.send(new CreateInvalidationCommand({DistributionId:distribution,
        InvalidationBatch:{CallerReference:reference,Paths:{Quantity:1,Items:['/'+path+'*']}}}));
    }
  };
}

// Use the same explicit public fields for cache hits and database fallback.
export function present(row){
  const {road_id,version,road_side,position,frontage_id,capture_id,shop_id,floor_label,unit_label,name,offset_m,frontage_m}=row;
  const url='/api/v1/strip-images/'+capture_id+'/';
  const imageBytes=row.image_bytes;
  const image={};
  for(const {name} of imageProfiles){
    if(imageBytes?imageBytes[name]>0:['thumb','tile','full'].includes(name))image[name]=url+name;
  }
  return {...serialize({road_id,version,road_side,position,frontage_id,capture_id,shop_id,floor_label,unit_label,name,offset_m,frontage_m}),
    label:road_side[0].toUpperCase()+position,image,imageBytes};
}

export async function buildNext(db,cache){
  const lease=randomUUID();
  const [job]=await db.run(`UPDATE walkin.strip_cache_jobs SET state='working',lease=$1,tries=tries+1,
    available_at=now()+interval '3 minutes'
    WHERE id=(SELECT id FROM walkin.strip_cache_jobs WHERE state IN ('queued','working') AND available_at<=now()
      ORDER BY retired DESC,available_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`,[lease]);
  if(!job)return false;
  try{
    if(job.retired){
      // Each side is capped at 600 slots. A crashed writer may have left partial pages.
      const count=job.digests?.length??10;
      for(let p=0;p<count;p++)await cache.remove(file(job,p));
      await cache.invalidate(prefix(job),'strip-'+job.id);
      await db.run('DELETE FROM walkin.strip_cache_jobs WHERE id=$1 AND lease=$2',[job.id,lease]);
      return true;
    }
    const rows=await db.run(`SELECT f.* FROM walkin.visible_frontages f
      JOIN walkin.strip_cache_jobs j ON j.road_id=f.road_id AND j.version=f.version
      WHERE j.id=$1 AND j.lease=$2 AND NOT j.retired ORDER BY f.road_side,f.position`,[job.id,lease]);
    const sides={left:[],right:[]};
    for(const row of rows)sides[row.road_side].push(present(row));
    const digests=[];
    const length=Math.max(1,sides.left.length,sides.right.length);
    for(let i=0;i<length;i+=pageSize){
      const bytes=Buffer.from(JSON.stringify({left:sides.left.slice(i,i+pageSize),right:sides.right.slice(i,i+pageSize)}));
      await cache.put(file(job,digests.length),bytes,'application/json');
      digests.push(sha(bytes));
    }
    // A concurrent withdrawal can retire the job during an S3 operation. Never mark it live.
    await db.run(`UPDATE walkin.strip_cache_jobs SET lease=NULL,available_at=now(),last_error=NULL,
      state=CASE WHEN retired THEN 'queued' ELSE 'ready' END,digests=$3 WHERE id=$1 AND lease=$2`,
      [job.id,lease,JSON.stringify(digests)]);
  }catch(error){
    await db.run(`UPDATE walkin.strip_cache_jobs SET lease=NULL,last_error=$3,
      state=CASE WHEN tries>=8 THEN 'dead' ELSE 'queued' END,
      available_at=now()+least(300,power(2,tries))*interval '1 second'
      WHERE id=$1 AND lease=$2`,[job.id,lease,job.retired?'invalidation_failed':'publish_failed']);
    console.warn('Strip cache job failed',job.id,error.name);
  }
  return true;
}

export async function cachedStrip(db,cache,id,page,limit){
  const sql=`SELECT r.id,r.name,r.length_m,r.start_label,r.end_label,r.strip_version,j.id AS generation,j.digests
    FROM walkin.roads r JOIN walkin.markets m ON m.id=r.market_id AND m.status='published'
    JOIN walkin.strip_cache_jobs j ON j.road_id=r.id AND j.version=r.strip_version
    WHERE r.id=$1 AND NOT j.retired AND j.state='ready'`;
  const [current]=await db.run(sql,[id]);
  if(!current)return null;
  const {generation,digests,...road}=current;
  const job={road_id:id,version:road.strip_version,id:generation};
  const start=page*limit,first=Math.floor(start/pageSize),end=Math.floor((start+limit)/pageSize);
  const offset=start%pageSize;
  const result={road:serialize(road),version:job.version,left:[],right:[],nextPage:null};
  try{
    for(let p=first;p<=end&&p<digests.length;p++){
      const bytes=await cache.read(file(job,p));
      if(sha(bytes)!==digests[p])throw Error('Invalid strip page');
      const content=JSON.parse(bytes);
      for(const side of ['left','right'])result[side].push(...content[side]);
    }
    for(const side of ['left','right']){
      if(result[side].length>offset+limit)result.nextPage=page+1;
      result[side]=result[side].slice(offset,offset+limit);
    }
  }catch(error){
    console.warn('Strip cache read failed',generation,error.name);
    return null;
  }
  // No database transaction or lock is held across a remote read.
  const [fresh]=await db.run(sql,[id]);
  return fresh?.generation===generation?result:null;
}

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,generateKeyPairSync} from 'node:crypto';
import {stripCache,buildNext,cachedStrip} from '../platform/strip/cache.js';
import {captureStore,sha} from '../platform/strip/storage.js';
import {memoryCache,stripMemory} from '../platform/strip/memory.js';

test('memory cache stays under its ceiling and evicts the least recently used entry',()=>{
  const cache=memoryCache(100,60);
  cache.set('a','A',40);cache.set('b','B',40);
  assert.equal(cache.get('a'),'A');
  cache.set('c','C',40);
  assert.equal(cache.get('b'),undefined);
  assert.equal(cache.get('a'),'A');
  assert.equal(cache.get('c'),'C');
  assert.equal(cache.bytes,80);
  cache.set('big','X',61);
  assert.equal(cache.get('big'),undefined);
  cache.set('a','A2',10);
  assert.equal(cache.bytes,50);
  cache.delete('a');cache.delete('missing');
  assert.equal(cache.bytes,40);assert.equal(cache.count,1);
  assert.equal(stripMemory({STRIP_MEMORY_MB:'0'}),null);
  assert.ok(stripMemory({}));
  assert.throws(()=>stripMemory({STRIP_MEMORY_MB:'lots'}));
});

test('CloudFront requests are short lived, scoped to processed content and never redirect',async()=>{
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{format:'pem',type:'pkcs8'}});
  const env={AWS_REGION:'ap-south-1',STRIP_CDN_DOMAIN:'example.cloudfront.net',STRIP_KEY_ID:'KEY123',
    STRIP_PRIVATE_KEY:privateKey,STRIP_DISTRIBUTION_ID:'DIST123'};
  const calls=[];
  let key='derivatives/'+randomUUID()+'/'+randomUUID()+'/tile';
  const http=async(url,options)=>{
    const signed=new URL(url);
    assert.equal(options.redirect,'error');
    assert.equal(signed.hostname,env.STRIP_CDN_DOMAIN);
    assert.equal(signed.pathname,'/'+key);
    const params=signed.searchParams;
    assert.equal(params.get('Key-Pair-Id'),env.STRIP_KEY_ID);
    assert.ok(params.get('Signature'));
    assert.equal(params.get('Hash-Algorithm'),'SHA256');
    const seconds=Number(params.get('Expires'))-Date.now()/1000;
    assert.ok(seconds>0&&seconds<=31);
    return new Response('tile',{headers:{'Content-Type':'image/webp'}});
  };
  const cloudfront={send:async command=>calls.push(command.input)};
  const cache=stripCache({direct:true},env,{http,cloudfront});
  for(const name of ['placeholder','thumb','small','tile','full']){
    key=key.slice(0,key.lastIndexOf('/')+1)+name;
    assert.equal((await cache.read(key)).toString(),'tile');
  }
  await assert.rejects(cache.read('captures/'+randomUUID()+'/original'),/Invalid cache path/);
  await assert.rejects(cache.read('strips/../../captures/original'));
  await cache.invalidate('derivatives/abc/','withdraw-abc');
  assert.deepEqual(calls,[{DistributionId:'DIST123',InvalidationBatch:{CallerReference:'withdraw-abc',
    Paths:{Quantity:1,Items:['/derivatives/abc/*']}}}]);
  assert.throws(()=>stripCache({direct:true},{...env,STRIP_CDN_DOMAIN:'not-a-distribution.example'}));
  const worker=stripCache({direct:true},{...env,STRIP_PRIVATE_KEY:undefined},{workerOnly:true});
  await assert.rejects(worker.read(key));
  const miss=stripCache({direct:true},env,{http:async()=>new Response('forbidden',{status:403})});
  await assert.rejects(miss.read(key));
});

test('an S3 retry cannot replace a different cached object',async()=>{
  const commands=[];
  const body=Buffer.from('{}'),key='strips/'+randomUUID()+'/1/'+randomUUID()+'/page-0';
  let checksum=Buffer.from(sha(body),'hex').toString('base64');
  const store=captureStore({CAPTURE_BUCKET:'test-bucket'},{
    async send(command){
      commands.push(command);
      if(command.constructor.name==='PutObjectCommand')throw Object.assign(Error('exists'),{$metadata:{httpStatusCode:412}});
      return {ChecksumSHA256:checksum,ContentType:'application/json'};
    }
  });
  await store.put(key,body,'application/json');
  assert.equal(commands[0].input.IfNoneMatch,'*');
  assert.match(commands[0].input.CacheControl,/s-maxage=86400/);
  checksum='unexpected';
  await assert.rejects(store.put(key,body,'application/json'));
});

test('cache paginates asymmetric sides and rejects generations changed during a read',async()=>{
  const job={road_id:randomUUID(),id:randomUUID(),version:3};
  const rows=Array.from({length:125},(_,i)=>({
    road_id:job.road_id,version:3,position:i+1,road_side:'left',capture_id:randomUUID(),name:'Shop '+i,
    original_key:'must never appear',collector_user_id:randomUUID(),latitude:28,longitude:70
  }));
  rows.push({...rows[0],road_side:'right',capture_id:randomUUID()});
  const objects=new Map();
  const cache={put:async(key,body)=>objects.set(key,body),read:async key=>objects.get(key)};
  let current;
  const db={async run(sql,params){
    if(sql.startsWith("UPDATE walkin.strip_cache_jobs SET state='working'"))return [job];
    if(sql.startsWith('SELECT f.*'))return rows;
    if(sql.startsWith('UPDATE walkin.strip_cache_jobs SET lease=NULL,available_at')){
      current={id:job.road_id,generation:job.id,strip_version:3,digests:JSON.parse(params[2])};
      return [];
    }
    if(sql.startsWith('SELECT r.id'))return [current];
    throw Error('Unexpected query');
  }};
  await buildNext(db,cache);
  assert.equal(objects.size,3);
  for(const value of objects.values())assert.doesNotMatch(value.toString(),/latitude|longitude|collector|original/);
  const cross=await cachedStrip(db,cache,job.road_id,1,45);
  assert.equal(cross.left[0].label,'L46');
  assert.equal(cross.left.at(-1).label,'L90');
  assert.equal(cross.nextPage,2);
  assert.deepEqual(cross.right,[]);
  const last=await cachedStrip(db,cache,job.road_id,2,60);
  assert.equal(last.left.length,5);
  assert.equal(last.nextPage,null);
  cache.read=async key=>{
    current={...current,generation:randomUUID()};
    return objects.get(key);
  };
  assert.equal(await cachedStrip(db,cache,job.road_id,0,12),null);
});

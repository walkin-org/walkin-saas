import {imageProfiles} from './quality.js';
import {cachedStrip,present} from './cache.js';
import {object,id,choice,str,reject,serialize} from '../validation.js';
import {queryParameter} from '../contract.js';
import {authorize,required,data,audit,conflict} from './common.js';

// Withdrawal and a new manifest are committed together. Never resurrect a prior version.
async function withdraw(run,actor,captureId,reason,admin) {
  const ref=await required(run,`SELECT r.id,r.market_id,r.strip_version FROM walkin.captures c
    JOIN walkin.capture_sessions s ON s.id=c.session_id JOIN walkin.roads r ON r.id=s.road_id
    WHERE c.id=$1 FOR UPDATE OF r`,[captureId]);
  if(admin)await authorize(run,actor,ref.market_id);
  await required(run,'SELECT capture_id FROM walkin.visible_frontages WHERE capture_id=$1',[captureId]);
  await run("UPDATE walkin.captures SET status='withdrawn',privacy_cleared=false WHERE id=$1",[captureId]);
  const next=ref.strip_version+1;
  await run('INSERT INTO walkin.strip_versions(road_id,version,actor) VALUES($1,$2,$3)',[ref.id,next,actor.id]);
  await run(`INSERT INTO walkin.strip_entries(road_id,version,road_side,position,frontage_id,capture_id)
    SELECT road_id,$2,road_side,row_number() OVER(PARTITION BY road_side ORDER BY position),frontage_id,capture_id
    FROM walkin.visible_frontages WHERE road_id=$1`,[ref.id,next]);
  await run('UPDATE walkin.roads SET strip_version=$2 WHERE id=$1',[ref.id,next]);
  await audit(run,actor,'withdraw',captureId,reason);
  return {id:captureId,status:'withdrawn',version:next};
}
export function deliveryApi(route,db,store){
  route('get','/roads/:id/strip','Current privacy-cleared road strip',null,async({params,query},res)=>{
    const page=Number(query.page??0),limit=Number(query.limit??12);
    if(!Number.isInteger(page)||page<0||page>600||!Number.isInteger(limit)||limit<1||limit>60)
      reject(400,'invalid_page','Use a page number and 1 to 60 shops per side.');
    const checkVersion=version=>{
      if((page||query.version!==undefined)&&Number(query.version)!==version)conflict('Strip version changed. Reload the first page.');
    };
    // Snapshot generations rotate with every visibility change, so a stored page is never stale.
    const generation=()=>db.stripMemory?db.run(`SELECT r.strip_version AS version,j.id FROM walkin.roads r
      JOIN walkin.markets m ON m.id=r.market_id AND m.status='published'
      JOIN walkin.strip_cache_jobs j ON j.road_id=r.id AND j.version=r.strip_version AND NOT j.retired
      WHERE r.id=$1 AND r.strip_version>0`,[params.id]).then(rows=>rows[0]):null;
    const before=await generation();
    const slot=before&&'strip/'+before.id+'/'+page+'/'+limit;
    if(slot){
      const body=db.stripMemory.get(slot);
      if(body){
        checkVersion(before.version);
        return res.set('X-Strip-Source','memory').type('json').send(body);
      }
    }
    const remember=async view=>{
      if(!slot)return;
      const body=JSON.stringify({data:view});
      // Keep the page only if nothing changed while it was being read.
      if((await generation())?.id===before.id)db.stripMemory.set(slot,body,Buffer.byteLength(body));
    };
    if(db.stripCache){
      const hit=await cachedStrip(db,db.stripCache,params.id,page,limit);
      if(hit){
        checkVersion(hit.version);
        await remember(hit);
        return res.set('X-Strip-Source','snapshot').json({data:hit});
      }
    }
    const view=await db.transaction(async run=>{
      const r=await required(run,`SELECT r.id,r.name,r.length_m,r.start_label,r.end_label,r.strip_version FROM walkin.roads r
        JOIN walkin.markets m ON m.id=r.market_id AND m.status='published'
        WHERE r.id=$1 AND r.strip_version>0 FOR SHARE OF r`,[params.id]);
      checkVersion(r.strip_version);
      const result={road:serialize(r),version:r.strip_version,left:[],right:[],nextPage:null};
      for(const side of ['left','right']){
        const rows=await run(`SELECT * FROM walkin.visible_frontages WHERE road_id=$1 AND road_side=$2
          ORDER BY position LIMIT $3 OFFSET $4`,[r.id,side,limit+1,page*limit]);
        if(rows.length>limit)result.nextPage=page+1;
        result[side]=rows.slice(0,limit).map(present);
      }
      return result;
    });
    await remember(view);
    res.set('X-Strip-Source','database').json({data:view});
  },{parameters:['page','limit','version'].map(n=>queryParameter(n))});
  for(const {name} of imageProfiles){
    route('get','/strip-images/:id/'+name,'Read visible '+name+' derivative',null,async({params},res)=>{
      const v=await required(db.run,`SELECT v.storage_key FROM walkin.visible_frontages f
        JOIN walkin.image_variants v ON v.capture_id=f.capture_id WHERE f.capture_id=$1 AND v.variant=$2`,[params.id,name]);
      // The visibility check above runs on every request. Stored objects are immutable.
      let bytes=db.stripMemory?.get(v.storage_key);
      if(bytes)return res.set('X-Strip-Source','memory').type('image/webp').send(bytes);
      if(db.stripCache){
        try{bytes=await db.stripCache.read(v.storage_key);}
        catch(error){console.warn('Strip image cache miss',params.id,error.name);}
      }
      bytes??=await store.read(v.storage_key);
      await required(db.run,'SELECT 1 FROM walkin.visible_frontages WHERE capture_id=$1',[params.id]);
      db.stripMemory?.set(v.storage_key,bytes,bytes.length);
      res.type('image/webp').send(bytes);
    });
  }
  route('post','/reports','Report a specific published capture',
    object({captureId:id(),kind:choice('privacy','closed','wrong_name','wrong_photo','wrong_position','other'),note:str(500)},['captureId','kind']),
    async({user,body:b},res)=>{
      data(res,await db.transaction(async run=>{
        await run('SELECT pg_advisory_xact_lock(hashtext($1))',[b.captureId]);
        const [prior]=await run('SELECT id,status FROM walkin.place_reports WHERE capture_id=$1 AND reporter_user_id=$2 AND kind=$3',[b.captureId,user.id,b.kind]);
        if(prior)return prior;
        if(b.kind==='privacy')await withdraw(run,user,b.captureId,'Privacy hold',false);
        else await required(run,'SELECT capture_id FROM walkin.visible_frontages WHERE capture_id=$1',[b.captureId]);
        return required(run,`INSERT INTO walkin.place_reports(capture_id,reporter_user_id,kind,note)
          VALUES($1,$2,$3,$4) RETURNING id,status`,[b.captureId,user.id,b.kind,b.note??null]);
      }));
    });
  route('post','/admin/captures/:id/withdraw','Remove a capture from the strip',object({reason:str(500)},['reason']),
    async({user,params,body},res)=>data(res,await db.transaction(run=>withdraw(run,user,params.id,body.reason,true))));
  route('get','/admin/reports','Open reports in authorized markets',null,async({user},res)=>{
    data(res,await db.run(`SELECT p.id,p.kind,p.note,p.capture_id,p.created_at,s.road_id FROM walkin.place_reports p
      JOIN walkin.captures c ON c.id=p.capture_id JOIN walkin.capture_sessions s ON s.id=c.session_id
      JOIN walkin.roads r ON r.id=s.road_id WHERE p.status='open'
      AND ($1 OR EXISTS(SELECT 1 FROM walkin.staff_scopes st WHERE st.user_id=$2 AND st.market_id=r.market_id))
      ORDER BY p.created_at,p.id LIMIT 100`,[user.role==='admin',user.id]));
  });
  route('post','/admin/reports/:id/decision','Close a report without automatically restoring withdrawn images',
    object({action:choice('accepted','rejected'),reason:str(500)},['action','reason']),async({user,params,body:b},res)=>{
      data(res,await db.transaction(async run=>{
        const report=await required(run,`SELECT r.market_id FROM walkin.place_reports p
          JOIN walkin.captures c ON c.id=p.capture_id JOIN walkin.capture_sessions s ON s.id=c.session_id
          JOIN walkin.roads r ON r.id=s.road_id WHERE p.id=$1 AND p.status='open' FOR UPDATE OF p`,[params.id]);
        await authorize(run,user,report.market_id);
        await audit(run,user,'report_'+b.action,params.id,b.reason);
        return required(run,'UPDATE walkin.place_reports SET status=$1,resolved_at=now() WHERE id=$2 RETURNING id,status',[b.action,params.id]);
      }));
    });
}

import {randomUUID} from 'node:crypto';
import {id,str,integer,num,object,choice,bool,reject,uuid} from '../validation.js';
import {queryParameter} from '../contract.js';
import {required,data,conflict,captureFor,sessionFor,audit} from './common.js';
import {preview,variants} from './quality.js';
import {notify} from './worker.js';

const mask=object({x:num(0,0.99999),y:num(0,0.99999),w:num(0.00001,1),h:num(0.00001,1)},['x','y','w','h']);
const decision=object({
  revision:integer(1),action:choice('approve','reject'),reason:str(500),shopId:id(),createShop:bool,floorLabel:str(80),unitLabel:str(80),
  offsetM:num(0,100000),frontageM:num(0.01,100000),privacyCleared:bool,masks:{type:'array',items:mask,maxItems:100}
},['revision','action','reason']);

function reviewable(s,c,b) {
  if(s.status!=='finished'||s.revision!==b.revision||!['flagged','needs_review'].includes(c.status))
    conflict('Capture or session changed. Refresh before deciding.');
}

export function reviewApi(route,db,store) {
  route('get','/admin/captures','Review queue with scores and assignment context',null,async({query,user},res)=>{
    data(res,await db.run(`SELECT c.id,c.session_id,c.shop_name,c.status,c.attempt,c.offset_m,c.accuracy_m,c.decision_reason,
      o.position,o.note,r.name AS road_name,r.length_m,s.road_side,s.revision,s.road_id,
      (SELECT jsonb_agg(jsonb_build_object('code',k.check_code,'result',k.result,'score',k.score,'threshold',k.threshold)
          ORDER BY k.check_code) FROM walkin.capture_checks k WHERE k.capture_id=c.id AND k.revision=s.revision) AS checks
      FROM walkin.captures c JOIN walkin.capture_sessions s ON s.id=c.session_id
      JOIN walkin.observations o ON o.id=c.observation_id JOIN walkin.roads r ON r.id=s.road_id
      WHERE s.status='finished' AND c.status<>'replaced' AND s.collector_user_id<>$1
      AND ($2 OR EXISTS(SELECT 1 FROM walkin.staff_scopes p WHERE p.user_id=$1 AND p.market_id=r.market_id))
      AND ($3::text IS NULL OR c.status=$3) AND ($4::uuid IS NULL OR s.id=$4) AND ($5::uuid IS NULL OR c.id>$5)
      ORDER BY c.id LIMIT 100`,[user.id,user.role==='admin',query.status??null,query.sessionId?uuid(query.sessionId):null,query.after?uuid(query.after):null]));
  },{parameters:['status','sessionId','after'].map(v=>queryParameter(v))});
  route('get','/admin/captures/:id/preview','Private metadata-free review preview',null,async({params,user},res)=>{
    const {c,s}=await captureFor(db.run,params.id,user,true,false);
    if(s.status!=='finished'||!['needs_review','flagged'].includes(c.status))conflict('No active review.');
    res.type('image/webp').send(await preview(c,await store.read(c.original_key)));
  });
  route('post','/admin/captures/:id/decision','Approve a redacted photo or request a retake',decision,
    async({params,user,body:b},res)=>{
      const {c,s}=await captureFor(db.run,params.id,user,true,false);
      reviewable(s,c,b);
      const assets=[];
      if(b.action==='approve'){
        if(c.status!=='needs_review'||Boolean(b.shopId)===Boolean(b.createShop)||!b.privacyCleared||!b.masks||b.offsetM===undefined)
          reject(422,'privacy_required','Resolve failures, match a shop, confirm the offset and explicitly clear privacy.');
        const [{passed}]=await db.run(`SELECT count(*)::int AS passed FROM walkin.capture_checks
          WHERE capture_id=$1 AND revision=$2 AND result IN ('pass','inconclusive')
          AND check_code IN ('resolution','sharpness','exposure','duplicate','location','sequence')`,[c.id,s.revision]);
        if(passed!==6)conflict('A failed check requires a retake.');
        if(b.offsetM+(b.frontageM||0)>s.length_m)reject(422,'outside_road','Frontage exceeds the path length.');
        const batch=randomUUID();
        try{
          for(const variant of await variants(c,await store.read(c.original_key),b.masks)){
            const key='derivatives/'+c.id+'/'+batch+'/'+variant.name;
            await store.put(key,variant.bytes);
            assets.push({...variant,key});
          }
        }catch(error){
          await Promise.allSettled(assets.map(a=>store.remove(a.key)));
          throw error;
        }
      }
      let result;
      try {
        result=await db.transaction(async run=>{
          const {s:session,c:current}=await captureFor(run,c.id,user,true);
          reviewable(session,current,b);
          if(current.status!==c.status)conflict('Review changed.');
          const who={id:c.id,revision:s.revision,collector_user_id:s.collector_user_id};
          if(b.action==='reject'){
            await run(`UPDATE walkin.captures SET status='flagged',decision_reason=$2,reviewed_by=$3,reviewed_at=now() WHERE id=$1`,[c.id,b.reason,user.id]);
            await notify(run,who,'retake',b.reason);
          }else{
            let shopId=b.shopId;
            if(b.createShop){
              if(user.role!=='admin')reject(403,'admin_required','Only administrators can create published shops.');
              const shop=await required(run,"INSERT INTO walkin.shops(name,road_id,status) VALUES($1,$2,'published') RETURNING id",
                [current.shop_name,s.road_id]);
              shopId=shop.id;
              await audit(run,user,'create_shop',shop.id,b.reason);
            }
            // A second frontage on a corner shop must belong to the same market.
            await required(run,`SELECT sh.id FROM walkin.shops sh JOIN walkin.roads sr ON sr.id=sh.road_id
              WHERE sh.id=$1 AND sr.market_id=$2 AND sh.status='published' FOR SHARE OF sh`,[shopId,s.market_id]);
            const f=await required(run,`INSERT INTO walkin.shop_frontages(shop_id,road_id,road_side,floor_label,unit_label)
              VALUES($1,$2,$3,$4,$5) ON CONFLICT(shop_id,road_id,road_side,floor_label,unit_label)
              DO UPDATE SET shop_id=EXCLUDED.shop_id RETURNING id`,[shopId,s.road_id,s.road_side,b.floorLabel||'',b.unitLabel||'']);
            const [conflictRow]=await run(`SELECT o.position FROM walkin.captures c
              JOIN walkin.observations o ON c.observation_id=o.id
              JOIN walkin.observations target ON target.id=$2
              WHERE c.session_id=$1 AND c.status='verified' AND (c.frontage_id=$3
                OR (o.position<target.position AND c.offset_m>$4)
                OR (o.position>target.position AND c.offset_m<$4)) LIMIT 1`,
              [s.id,c.observation_id,f.id,b.offsetM]);
            if(conflictRow)conflict('Check the shop match and distance against position '+conflictRow.position);
            for(const a of assets)await run(`INSERT INTO walkin.image_variants(capture_id,variant,storage_key,width,height,byte_size)
              VALUES($1,$2,$3,$4,$5,$6)`,[c.id,a.name,a.key,a.width,a.height,a.bytes.length]);
            await run(`UPDATE walkin.captures SET status='verified',reviewed_by=$2,reviewed_at=now(),privacy_cleared=true,
              masks=$3,frontage_id=$4,offset_m=$5,frontage_m=$6,decision_reason=$7 WHERE id=$1`,
              [c.id,user.id,JSON.stringify(b.masks),f.id,b.offsetM,b.frontageM??null,b.reason]);
            await notify(run,who,'verified','Photo approved for this survey.');
          }
          await audit(run,user,b.action,c.id,b.reason);
          return {id:c.id,status:b.action==='approve'?'verified':'flagged'};
        });
      }catch(error){
        // Never erase a live derivative on an ambiguous COMMIT acknowledgement.
        for(const a of assets) {
          try{
            const linked=await db.run('SELECT 1 FROM walkin.image_variants WHERE storage_key=$1',[a.key]);
            if(!linked.length)await store.remove(a.key);
          }catch{console.warn('Review derivative needs reconciliation',c.id);}
        }
        throw error;
      }
      data(res,result);
    });
  route('post','/admin/sessions/:id/decision','Publish a complete road side or return it',
    object({action:choice('accept','return'),revision:integer(1),stripVersion:integer(),reason:str(500),
      removedFrontages:{type:'array',maxItems:600,items:object({
        id:id(),reason:choice('closed','moved','duplicate','incorrect_match','no_longer_visible')
      },['id','reason'])}},['action','revision','stripVersion','reason']),
    async({params,body:b,user},res)=>{
      data(res,await db.transaction(async run=>{
        const s=await sessionFor(run,params.id,user,true);
        if(s.status!=='finished'||s.revision!==b.revision)conflict('The submitted session has changed.');
        if(b.action==='return'){
          await run("UPDATE walkin.capture_sessions SET status='abandoned' WHERE id=$1",[s.id]);
          await run("UPDATE walkin.road_assignments SET status='cancelled' WHERE id=$1",[s.assignment_id]);
          await run(`INSERT INTO walkin.notifications(user_id,capture_id,revision,kind,message)
            SELECT $1,id,$2,'returned',$3 FROM walkin.captures WHERE session_id=$4 AND status<>'replaced' LIMIT 1`,
            [s.collector_user_id,s.revision,b.reason,s.id]);
          await audit(run,user,'return',s.id,b.reason);
          return {id:s.id,status:'abandoned'};
        }
        const road=await required(run,'SELECT * FROM walkin.roads WHERE id=$1 FOR UPDATE',[s.road_id]);
        if(road.strip_version!==b.stripVersion)conflict('Review the new live strip before replacing it.');
        const slots=await run(`SELECT o.kind,c.status,c.frontage_id,c.offset_m,c.frontage_m FROM walkin.observations o
          LEFT JOIN walkin.captures c ON c.observation_id=o.id AND c.status<>'replaced'
          WHERE o.session_id=$1 ORDER BY o.position`,[s.id]);
        const photos=slots.filter(o=>o.kind==='shopfront');
        if(slots.length!==s.expected_slots||!photos.length||photos.some(c=>c.status!=='verified'))
          conflict('Every shop must have a verified, privacy-cleared attempt.');
        if(new Set(photos.map(c=>c.frontage_id)).size!==photos.length)conflict('Two captures reference the same frontage.');
        if(photos.some((c,i)=>i>0&&c.offset_m<photos[i-1].offset_m))conflict('Positions run backwards. Check walking order.');
        const prior=await run('SELECT frontage_id FROM walkin.visible_frontages WHERE road_id=$1 AND road_side=$2',[s.road_id,s.road_side]);
        const missing=prior.filter(p=>!photos.some(c=>p.frontage_id===c.frontage_id)).map(p=>p.frontage_id);
        if(JSON.stringify(missing.sort())!==JSON.stringify((b.removedFrontages||[]).map(f=>f.id).sort()))conflict('Explicitly account for every missing frontage. A gap alone cannot retire a shop.');
        await run("UPDATE walkin.capture_sessions SET status='accepted',accepted_at=now() WHERE id=$1",[s.id]);
        await run("UPDATE walkin.road_assignments SET status='accepted' WHERE id=$1",[s.assignment_id]);
        const version=road.strip_version+1;
        await run('INSERT INTO walkin.strip_versions(road_id,version,actor) VALUES($1,$2,$3)',[road.id,version,user.id]);
        await run(`INSERT INTO walkin.strip_entries(road_id,version,road_side,position,frontage_id,capture_id)
          SELECT road_id,$2,road_side,position,frontage_id,capture_id FROM walkin.visible_frontages WHERE road_id=$1 AND road_side<>$3`,
          [road.id,version,s.road_side]);
        await run(`INSERT INTO walkin.strip_entries(road_id,version,road_side,position,frontage_id,capture_id)
          SELECT $1,$2,$3,row_number() OVER(ORDER BY o.position),c.frontage_id,c.id
          FROM walkin.captures c JOIN walkin.observations o ON o.id=c.observation_id WHERE c.session_id=$4 AND c.status='verified'`,
          [road.id,version,s.road_side,s.id]);
        await run('UPDATE walkin.roads SET strip_version=$1 WHERE id=$2',[version,road.id]);
        await audit(run,user,'publish',s.id,b.reason+' Removed: '+JSON.stringify(b.removedFrontages||[]));
        return {id:s.id,status:'accepted',version};
      }));
    });
}

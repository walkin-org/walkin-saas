import {id,object,str,num,integer,choice,reject,serialize} from '../validation.js';
import {required,data,conflict,sessionFor,captureFor} from './common.js';
import {sha,maxBytes,confirm} from './storage.js';
import {enqueue} from './worker.js';

const shot={
  id:id(),shopName:str(160),latitude:num(-90,90),longitude:num(-180,180),accuracyM:num(0,10000),
  headingDeg:num(0,359.99999),capturedAt:str(50,{format:'date-time'}),
  mime:choice('image/png','image/jpeg'),byteSize:integer(1,maxBytes),sha256:str(64,{pattern:'^[a-f0-9]{64}$'})
};
const photoFields=['id','shopName','capturedAt','mime','byteSize','sha256'];
const observation=object({...shot,kind:choice('shopfront','gap','inaccessible'),sequence:integer(1,600),note:str(500)},['id','kind','sequence']);
const retake=object(shot,photoFields);

export function collectorApi(route,db,store) {
  route('get','/collector/roads','My assigned road sides',null,async({user},res)=>{
    data(res,await db.run(`SELECT a.id AS assignment_id,a.road_id,a.road_side,a.status,a.geometry_version,a.due_on,
      r.name,r.path_points,r.start_label,r.end_label,r.length_m,s.id AS session_id,s.revision
      FROM walkin.road_assignments a JOIN walkin.roads r ON r.id=a.road_id
      LEFT JOIN walkin.capture_sessions s ON s.assignment_id=a.id
      WHERE a.collector_user_id=$1 AND a.status IN ('assigned','in_progress','submitted') ORDER BY a.due_on,a.id`,[user.id]));
  });
  route('post','/collector/sessions','Start or resume an assigned walk',
    object({id:id(),assignmentId:id(),geometryVersion:integer(1)},['id','assignmentId','geometryVersion']),
    async({body:b,user},res)=>{
      const session=await db.transaction(async run=>{
        const a=await required(run,`SELECT a.* FROM walkin.road_assignments a JOIN walkin.roads r ON r.id=a.road_id
          WHERE a.id=$1 AND a.collector_user_id=$2 AND r.geometry_version=a.geometry_version FOR UPDATE OF a`,[b.assignmentId,user.id]);
        if(a.geometry_version!==b.geometryVersion||a.status==='cancelled')conflict('Assignment changed since download.');
        const [existing]=await run('SELECT * FROM walkin.capture_sessions WHERE assignment_id=$1',[a.id]);
        if(existing){
          if(existing.id!==b.id)conflict('This assignment already has a session.');
          return existing;
        }
        if(a.status!=='assigned')conflict('Assignment is no longer open.');
        await run("UPDATE walkin.road_assignments SET status='in_progress' WHERE id=$1",[a.id]);
        return required(run,`INSERT INTO walkin.capture_sessions(id,assignment_id,road_id,road_side,collector_user_id,geometry_version)
          VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[b.id,a.id,a.road_id,a.road_side,user.id,a.geometry_version]);
      });
      data(res,session);
    });
  const registerAttempt=replace=>async({params,user,body:b},res)=>{
    const kind=replace?'shopfront':b.kind;
    if(kind==='shopfront') {
      if(photoFields.some(k=>b[k]===undefined))reject(422,'missing_photo','Incomplete photo metadata.');
      const fixes=[b.latitude,b.longitude,b.accuracyM].filter(v=>v!==undefined);
      if(fixes.length!==0&&fixes.length!==3)reject(422,'gps','Supply a complete GPS fix or omit all three fields.');
    }else if(Object.keys(b).some(k=>!['id','sequence','kind','note'].includes(k)))reject(422,'gap','Gaps cannot have photos.');
    const hash=sha(JSON.stringify([params.id,Object.entries(b).sort(([a],[d])=>a.localeCompare(d))]));
    const c=await db.transaction(async run=>{
      const prior=replace?await captureFor(run,params.id,user):null;
      const s=prior?.s||await sessionFor(run,params.id,user);
      const [old]=await run('SELECT * FROM walkin.captures WHERE id=$1',[b.id]);
      if(old){
        if(hash!==old.request_hash||s.id!==old.session_id)conflict('Capture ID reused with different content.');
        return old;
      }
      if(replace){
        if(s.status!=='finished'||prior.c.status!=='flagged')conflict('Only flagged photos can be retaken.');
        await run("UPDATE walkin.captures SET status='replaced' WHERE id=$1",[prior.c.id]);
      }else{
        const [slot]=await run('SELECT * FROM walkin.observations WHERE session_id=$1 AND sequence=$2',[s.id,b.sequence]);
        if(slot){
          if(kind!=='shopfront'&&slot.id===b.id&&slot.kind===kind&&slot.note===(b.note??null))return null;
          conflict('Sequence already recorded. Use the retake action.');
        }
        if(s.status!=='open')conflict('The survey has already been submitted.');
        await run(`INSERT INTO walkin.observations(id,session_id,sequence,position,kind,note) VALUES($1,$2,$3,$3,$4,$5)`,
          [b.id,s.id,b.sequence,kind,b.note??null]);
        if(kind!=='shopfront')return null;
      }
      const [{count}]=await run(`SELECT count(*)::int FROM walkin.captures c JOIN walkin.capture_sessions s ON s.id=c.session_id
        WHERE s.collector_user_id=$1 AND c.created_at>now()-interval '24 hours'`,[user.id]);
      if(count>=600)reject(429,'capture_limit','Daily capture limit reached.');
      return required(run,`INSERT INTO walkin.captures(id,session_id,observation_id,attempt,replaces_capture_id,shop_name,
        captured_at,latitude,longitude,accuracy_m,heading_deg,request_hash,original_key,sha256,byte_size,mime)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [b.id,s.id,prior?.c.observation_id??b.id,(prior?.c.attempt??0)+1,prior?.c.id??null,b.shopName,b.capturedAt,
        b.latitude??null,b.longitude??null,b.accuracyM??null,b.headingDeg??null,hash,'captures/'+b.id+'/original',b.sha256,b.byteSize,b.mime]);
    });
    res.json({data:{id:b.id,status:c?.status||'recorded',upload:c?.status==='uploading'?await store.ticket(c):null}});
  };
  route('post','/collector/sessions/:id/captures','Register a photo or a gap; retry to refresh upload URL',observation,registerAttempt(false));
  route('post','/collector/captures/:id/retake','Replace one flagged attempt',retake,registerAttempt(true));
  route('put','/collector/captures/:id/file','Upload immutable photo bytes to the local pilot',null,async(req,res)=>{
    if(store.direct)reject(404,'direct_only','Use the signed upload URL.');
    const {c}=await captureFor(db.run,req.params.id,req.user,false,false);
    if(c.status!=='uploading') conflict('Upload already confirmed.');
    if(!Buffer.isBuffer(req.body)||!req.is(c.mime))reject(415,'file_type','Use the registered image type.');
    confirm(c,req.body);
    await store.put(c.original_key,req.body);
    res.sendStatus(204);
  },{status:204});
  route('post','/collector/captures/:id/uploaded','Confirm immutable bytes and checksum',object({}),async({params,user},res)=>{
    const {c}=await captureFor(db.run,params.id,user,false,false);
    if(c.status==='uploading'){
      if(store.direct)await store.check(c);else confirm(c,await store.read(c.original_key));
    }
    const result=await db.transaction(async run=>{
      const {s,c:current}=await captureFor(run,c.id,user);
      if(current.status!=='uploading')return current.status;
      await run("UPDATE walkin.captures SET status='pending',uploaded_at=now() WHERE id=$1",[c.id]);
      if(s.status==='finished')await enqueue(run,s.id);
      return 'pending';
    });
    res.json({data:{id:c.id,status:result}});
  });
  route('post','/collector/sessions/:id/finish','Freeze a complete set of observations',
    object({expectedSlots:integer(1,600),manifest:{type:'array',maxItems:600,
      items:object({id:id(),kind:choice('shopfront','gap','inaccessible')},['id','kind'])}},['expectedSlots','manifest']),async({params,user,body},res)=>{
      data(res,await db.transaction(async run=>{
        const s=await sessionFor(run,params.id,user);
        if(body.manifest.length!==body.expectedSlots)conflict('List each slot in its original sequence.');
        const slots=await run(`SELECT o.id,o.sequence,o.kind,c.status FROM walkin.observations o
          LEFT JOIN walkin.captures c ON c.observation_id=o.id AND c.status<>'replaced'
          WHERE o.session_id=$1 ORDER BY o.sequence`,[s.id]);
        for(const slot of slots){
          const entry=body.manifest[slot.sequence-1];
          if(!entry||entry.id!==slot.id||entry.kind!==slot.kind)conflict('Check the observation at position '+slot.sequence);
        }
        if(s.status!=='open'){
          if(s.expected_slots===body.expectedSlots)return {id:s.id,status:s.status,revision:s.revision};
          conflict('Already submitted with a different slot count.');
        }
        const missing=Array.from({length:body.expectedSlots},(_,i)=>i+1).filter(n=>!slots.some(o=>o.sequence===n&&(o.kind!=='shopfront'||o.status==='pending')));
        if(missing.length||slots.length!==body.expectedSlots)conflict('Check slot count and upload missing positions: '+missing.join(', '));
        await run("UPDATE walkin.road_assignments SET status='submitted' WHERE id=$1",[s.assignment_id]);
        await run("UPDATE walkin.capture_sessions SET status='finished',expected_slots=$1,finished_at=now() WHERE id=$2",[slots.length,s.id]);
        await enqueue(run,s.id);
        return {id:s.id,status:'finished',revision:s.revision};
      }));
    });
  route('get','/collector/sessions/:id','Survey sync and review status',null,async({params,user},res)=>{
    const s=await sessionFor(db.run,params.id,user,false,false);
    const rows=await db.run(`SELECT o.sequence,o.position,o.kind,o.id AS observation_id,c.id,c.status,c.shop_name,c.decision_reason
      FROM walkin.observations o LEFT JOIN walkin.captures c ON c.observation_id=o.id AND c.status<>'replaced'
      WHERE o.session_id=$1 ORDER BY o.position`,[s.id]);
    res.json({data:{id:s.id,status:s.status,revision:s.revision,slots:rows.map(serialize)}});
  });
  route('get','/collector/notifications','Review decisions and retake instructions',null,async({user},res)=>{
    data(res,await db.run('SELECT * FROM walkin.notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100',[user.id]));
  });
  route('post','/collector/notifications/:id/read','Mark my notification read',object({}),async({params,user},res)=>{
    data(res,await required(db.run,'UPDATE walkin.notifications SET read_at=coalesce(read_at,now()) WHERE id=$1 AND user_id=$2 RETURNING id,read_at',[params.id,user.id]));
  });
}

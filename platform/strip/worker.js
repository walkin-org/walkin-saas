import {buildNext} from './cache.js';
import {randomUUID} from 'node:crypto';
import {processQueue} from './queue.js';
import {SQSClient} from '@aws-sdk/client-sqs';
import {inspect,hamming} from './quality.js';

export async function notify(run,c,kind,message) {
  await run(`INSERT INTO walkin.notifications(user_id,capture_id,revision,kind,message)
    VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,[c.collector_user_id,c.id,c.revision,kind,message]);
}

export async function enqueue(run,sessionId) {
  await run(`INSERT INTO walkin.capture_jobs(capture_id,revision)
    SELECT c.id,s.revision FROM walkin.captures c JOIN walkin.capture_sessions s ON c.session_id=s.id
    WHERE s.id=$1 AND s.status='finished' AND c.status='pending' ON CONFLICT DO NOTHING`,[sessionId]);
}

const reasons={resolution:'Use a photo at least 1080 pixels on both sides.',sharpness:'Retake with the sign in focus.',
  exposure:'Retake in even lighting.',location:'Retake closer to the assigned road.'};

// A short lease survives worker restarts. Only the current lease and session revision may commit.
async function claim(db,job) {
  const lease=randomUUID();
  return (await db.run(`UPDATE walkin.capture_jobs SET state='working',tries=tries+1,lease=$1,available_at=now()+interval '3 minutes'
    WHERE (capture_id,revision)=(SELECT capture_id,revision FROM walkin.capture_jobs
      WHERE state IN ('ready','working') AND available_at<=now()
        AND ($2::uuid IS NULL OR (capture_id=$2 AND revision=$3))
      ORDER BY available_at,capture_id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING *`,[lease,job?.capture_id??null,job?.revision??null]))[0];
}

async function decision(run,c,result) {
  // Serialize only the short comparison and commit, not file reads or CPU work.
  await run('SELECT id FROM walkin.roads WHERE id=$1 FOR UPDATE',[c.road_id]);
  const others=await run(`SELECT c.perceptual_hash,c.session_id,c.offset_m,o.position,c.captured_at
    FROM walkin.captures c JOIN walkin.capture_sessions s ON s.id=c.session_id
    JOIN walkin.observations o ON o.id=c.observation_id WHERE s.road_id=$1 AND c.id<>$2
    AND c.status IN ('needs_review','verified') AND c.perceptual_hash IS NOT NULL`,[c.road_id,c.id]);
  let min=65,ordered=result.offset!==null;
  for(const other of others){
    min=Math.min(min,hamming(other.perceptual_hash,result.hash));
    if(other.session_id===c.session_id && other.offset_m!==null){
      const direction=Math.sign(c.position-other.position);
      if((result.offset-other.offset_m)*direction<0 || (c.attempt===1 && (new Date(c.captured_at)-new Date(other.captured_at))*direction<0)) ordered=false;
    }
  }
  result.checks.push(['duplicate',min<=6?'inconclusive':'pass',min===65?null:min,6],
    ['sequence',ordered?'pass':'inconclusive',result.offset,null]);
  for(const [code,outcome,score,threshold,detail={}] of result.checks){
    await run(`INSERT INTO walkin.capture_checks(capture_id,revision,check_code,result,score,threshold,algorithm_version,detail_json)
      VALUES ($1,$2,$3,$4,$5,$6,'pilot-1',$7)`,[c.id,c.revision,code,outcome,score,threshold,JSON.stringify(detail)]);
  }
  const fail=result.checks.find(row=>row[1]==='fail');
  const message=fail?reasons[fail[0]]:'Awaiting privacy and placement review.';
  await run('UPDATE walkin.captures SET status=$2,perceptual_hash=$3,offset_m=$4,decision_reason=$5 WHERE id=$1',
    [c.id,fail?'flagged':'needs_review',result.hash,result.offset,message]);
  if(fail)await notify(run,c,'flagged',message);
}

export async function verifyNext(db,store,job) {
  const task=await claim(db,job);
  if(!task)return false;
  const {capture_id:id,revision,lease}=task;
  const [c]=await db.run(`SELECT c.*,s.road_id,s.collector_user_id,s.revision,r.path_points,o.position
    FROM walkin.captures c JOIN walkin.capture_sessions s ON s.id=c.session_id
    JOIN walkin.roads r ON r.id=s.road_id JOIN walkin.observations o ON o.id=c.observation_id
    WHERE c.id=$1 AND s.revision=$2 AND s.status='finished' AND c.status='pending'`,[id,revision]);
  let result,bytes;
  if(c) {
    try{
      bytes=await store.read(c.original_key);
      result=await inspect(c,bytes,c.path_points);
    }catch(error){console.warn('Capture verification failed',id,error.name);}
  }
  await db.transaction(async run=>{
    const valid=c && (await run(`SELECT id FROM walkin.capture_sessions WHERE id=$1 AND revision=$2 AND status='finished' FOR UPDATE`,[c.session_id,revision])).length;
    const [row]=await run('SELECT tries FROM walkin.capture_jobs WHERE capture_id=$1 AND revision=$2 AND lease=$3 FOR UPDATE',[id,revision,lease]);
    if(!row)return;
    let state='done';
    if(valid && (await run("SELECT id FROM walkin.captures WHERE id=$1 AND status='pending' FOR UPDATE",[id])).length){
      if(result)await decision(run,c,result);
      else if(row.tries<3||(!bytes&&row.tries<10))state='ready';
      else if(!bytes)state='dead'; // An outage is not a collector error. Redrive after storage recovers.
      else {
        state='dead';
        await run(`INSERT INTO walkin.capture_checks(capture_id,revision,check_code,result,algorithm_version)
          VALUES($1,$2,'decode','error','pilot-1')`,[id,revision]);
        await run("UPDATE walkin.captures SET status='needs_review',decision_reason='File verification failed. Request a retake.' WHERE id=$1",[id]);
      }
    }
    await run(`UPDATE walkin.capture_jobs SET state=$4,lease=NULL,available_at=now()+interval '15 seconds',last_error=$5
      WHERE capture_id=$1 AND revision=$2 AND lease=$3`,[id,revision,lease,state,state==='done'?null:bytes?'verification_failed':'storage_unavailable']);
  });
  return true;
}

// Access is revoked in SQL immediately. Physical deletion retries independently of publication.
export async function purgeWithdrawn(db,store) {
  const rows=await db.run(`SELECT c.id,array_agg(v.storage_key) AS keys FROM walkin.image_variants v JOIN walkin.captures c
    ON c.id=v.capture_id WHERE c.status='withdrawn' AND v.purged_at IS NULL GROUP BY c.id ORDER BY c.id LIMIT 4`);
  let removed=0;
  for(const row of rows){
    for(const key of row.keys){
      db.stripMemory?.delete(key);
      await store.remove(key);
    }
    await db.stripCache?.invalidate('derivatives/'+row.id+'/','withdraw-'+row.id);
    await db.run('UPDATE walkin.image_variants SET purged_at=now() WHERE capture_id=$1 AND purged_at IS NULL',[row.id]);
    removed+=row.keys.length;
  }
  return removed;
}

// The database remains authoritative. SQS messages only identify jobs, never private images.
export function startWorker(db,store,env=process.env) {
  const QueueUrl=env.DATABASE_MODE==='local'?null:env.STRIP_QUEUE_URL;
  const queue=QueueUrl && new SQSClient({region:env.AWS_REGION});
  let stopped=false,timer,running,nextPurge=0;
  async function tick() {
    let busy=false;
    try{
      if(Date.now()>=nextPurge){
        nextPurge=Date.now()+30000;
        try{await purgeWithdrawn(db,store);}
        catch(error){console.warn('Survey cleanup will retry',error.name);}
      }
      if(db.stripCache)busy=await buildNext(db,db.stripCache);
      if(!queue)busy=await verifyNext(db,store)||busy;
      else busy=await processQueue(db,queue,QueueUrl,job=>verifyNext(db,store,job),busy?0:5)||busy;
    }catch(error){console.error('Survey worker:',error.name);}
    if(!stopped){
      timer=setTimeout(()=>{running=tick();},busy?25:3000);
      if(env.STRIP_WORKER!=='external')timer.unref();
    }
  }
  running=tick();
  return async()=>{stopped=true;clearTimeout(timer);await running;queue?.destroy();};
}

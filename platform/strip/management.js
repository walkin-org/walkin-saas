import {id,object,str,num,integer,choice,reject} from '../validation.js';
import {required,data,conflict,sessionFor,audit,authorize} from './common.js';
import {segments} from './quality.js';
import {enqueue} from './worker.js';

async function staff(run,id) {
  const a=await required(run,"SELECT id,email,display_name FROM public.users WHERE id=$1 AND role='collector' AND disabled=0",[id]);
  await run(`INSERT INTO walkin.users(id,email,display_name,role_id)
    VALUES ($1,$2,$3,(SELECT id FROM walkin.roles WHERE tag='volunteer')) ON CONFLICT(id) DO NOTHING`,
    [a.id,a.email,a.display_name||a.email.split('@')[0]]);
}
const point=object({latitude:num(-90,90),longitude:num(-180,180)},['latitude','longitude']);
const points={type:'array',items:point,maxItems:500};
const side=choice('left','right');
export function managementApi(route,db){
  route('put','/admin/staff-scopes','Grant or revoke market duties',
    object({userId:id(),marketId:id(),duty:choice('reviewer','city_manager','remove')},['userId','marketId','duty']),
    async({user,body:b},res)=>{
      if(user.role!=='admin')reject(403,'admin_required','Administrator required.');
      await db.transaction(async run=>{
        if(b.duty==='remove')await run('DELETE FROM walkin.staff_scopes WHERE user_id=$1 AND market_id=$2',[b.userId,b.marketId]);
        else{
          await staff(run,b.userId);
          await run(`INSERT INTO walkin.staff_scopes(user_id,market_id,duty) VALUES ($1,$2,$3)
            ON CONFLICT(user_id,market_id) DO UPDATE SET duty=excluded.duty`,[b.userId,b.marketId,b.duty]);
        }
        await audit(run,user,'scope',b.userId,b.marketId+' '+b.duty);
      });
      data(res,b);
    });
  route('put','/admin/roads/:id/path','Define the walking direction and path',
    object({startLabel:str(150),endLabel:str(150),points,geometryVersion:integer(),resurveyAfterDays:integer(1,3650)},
      ['startLabel','endLabel','points','geometryVersion']),async({user,params,body:b},res)=>{
      const {length}=segments(b.points);
      data(res,await db.transaction(async run=>{
        const r=await required(run,'SELECT * FROM walkin.roads WHERE id=$1 FOR UPDATE',[params.id]);
        await authorize(run,user,r.market_id,true);
        if(!r.market_id)conflict('Link a market before drawing the path.');
        if(r.geometry_version!==b.geometryVersion||r.strip_version)conflict('Stale or published path. Survey a new alignment separately.');
        if((await run("SELECT 1 FROM walkin.road_assignments WHERE road_id=$1 AND status<>'cancelled'",[r.id])).length)conflict('Cancel active work before editing geometry.');
        await audit(run,user,'geometry',r.id,'Directed road path');
        return required(run,`UPDATE walkin.roads SET path_points=$1,length_m=$2,start_label=$3,end_label=$4,
          geometry_version=geometry_version+1,resurvey_after_days=coalesce($5,resurvey_after_days) WHERE id=$6 RETURNING *`,
          [JSON.stringify(b.points),length,b.startLabel,b.endLabel,b.resurveyAfterDays??null,r.id]);
      }));
    });
  route('post','/admin/road-assignments','Assign a side to a collector',
    object({roadId:id(),side,collectorId:id(),dueOn:str(10,{format:'date'})},['roadId','side','collectorId']),
    async({user,body:b},res)=>{
      data(res,await db.transaction(async run=>{
        const road=await required(run,'SELECT * FROM walkin.roads WHERE id=$1 FOR UPDATE',[b.roadId]);
        await authorize(run,user,road.market_id,true);
        if(!road.path_points)conflict('Save the road path first.');
        await staff(run,b.collectorId);
        const assignment=await required(run,`INSERT INTO walkin.road_assignments(road_id,road_side,collector_user_id,geometry_version,due_on)
          VALUES ($1,$2,$3,$4,$5) RETURNING *`,[road.id,b.side,b.collectorId,road.geometry_version,b.dueOn??null]);
        await audit(run,user,'assign',assignment.id,b.side);
        return assignment;
      }));
    });
  route('post','/admin/road-assignments/:id/cancel','Cancel open field work',
    object({reason:str(400)},['reason']),async({user,params,body},res)=>{
      await db.transaction(async run=>{
        const a=await required(run,`SELECT a.*,r.market_id FROM walkin.road_assignments a JOIN walkin.roads r ON r.id=a.road_id WHERE a.id=$1 FOR UPDATE OF a`,[params.id]);
        await authorize(run,user,a.market_id,true);
        if(a.status==='accepted')conflict('Use a new survey to replace published work.');
        await run("UPDATE walkin.road_assignments SET status='cancelled' WHERE id=$1",[a.id]);
        await run("UPDATE walkin.capture_sessions SET status='abandoned' WHERE assignment_id=$1",[a.id]);
        await audit(run,user,'cancel',a.id,body.reason);
      });
      data(res,{id:params.id,status:'cancelled'});
    });
  route('get','/admin/survey-roads','Road assignments, freshness and review scope',null,async({user},res)=>{
    data(res,await db.run(`SELECT r.id,r.name,r.market_id,r.start_label,r.end_label,r.geometry_version,r.length_m,r.strip_version,
      a.id AS assignment_id,a.road_side,a.collector_user_id,a.due_on,a.status,s.id AS session_id,s.revision,
      s.accepted_at, s.accepted_at+r.resurvey_after_days*interval '1 day' AS resurvey_at
      FROM walkin.roads r LEFT JOIN walkin.road_assignments a ON a.road_id=r.id AND a.status<>'cancelled'
      LEFT JOIN walkin.capture_sessions s ON s.assignment_id=a.id
      WHERE ($1 OR EXISTS(SELECT 1 FROM walkin.staff_scopes p WHERE p.user_id=$2 AND p.market_id=r.market_id))
      ORDER BY r.name,r.id,a.created_at DESC LIMIT 500`,[user.role==='admin',user.id]));
  });
  route('get','/admin/roads/:id/coverage','Road coverage including gaps and prior placements',null,async({params,user},res)=>{
    const road=await required(db.run,'SELECT * FROM walkin.roads WHERE id=$1',[params.id]);
    await authorize(db.run,user,road.market_id);
    const slots=await db.run(`SELECT s.id AS session_id,s.road_side,s.status AS session_status,s.revision,o.id AS observation_id,o.kind,
      o.note,o.position,c.id AS capture_id,c.status,c.shop_name,c.offset_m,c.frontage_id
      FROM walkin.capture_sessions s JOIN walkin.observations o ON o.session_id=s.id
      LEFT JOIN walkin.captures c ON c.observation_id=o.id AND c.status<>'replaced'
      WHERE s.road_id=$1 AND s.status='finished' ORDER BY s.road_side,o.position`,[road.id]);
    const current=await db.run('SELECT * FROM walkin.visible_frontages WHERE road_id=$1 ORDER BY road_side,position',[road.id]);
    res.json({data:{road,slots,current}});
  });
  route('get','/admin/collectors/:id/quality','Collector review and retake counts in scope',null,async({params,user},res)=>{
    data(res,await db.run(`SELECT r.market_id,count(*)::int AS attempts,count(*) FILTER(WHERE c.attempt>1)::int AS retakes,
      count(*) FILTER(WHERE c.status IN ('flagged','replaced'))::int AS flagged,count(*) FILTER(WHERE c.status='verified')::int AS verified
      FROM walkin.capture_sessions s JOIN walkin.roads r ON r.id=s.road_id JOIN walkin.captures c ON c.session_id=s.id
      WHERE s.collector_user_id=$1 AND ($2 OR EXISTS(SELECT 1 FROM walkin.staff_scopes p WHERE p.user_id=$3 AND p.market_id=r.market_id))
      GROUP BY r.market_id`,[params.id,user.role==='admin',user.id]));
  });
  route('patch','/admin/sessions/:id/order','Reorder a submitted session and repeat checks',
    object({revision:integer(1),order:{type:'array',items:id(),maxItems:600},reason:str(400)},['revision','order','reason']),
    async({params,user,body:b},res)=>{
      data(res,await db.transaction(async run=>{
        const s=await sessionFor(run,params.id,user,true);
        if(s.status!=='finished'||s.revision!==b.revision)conflict('Session is stale or closed.');
        const slots=await run('SELECT id FROM walkin.observations WHERE session_id=$1',[s.id]);
        if(new Set(b.order).size!==slots.length||slots.length!==b.order.length||!slots.every(o=>b.order.includes(o.id)))conflict('Submit every observation exactly once.');
        if((await run("SELECT 1 FROM walkin.captures WHERE session_id=$1 AND status IN ('verified','uploading')",[s.id])).length)
          conflict('Reorder before approval and after all uploads.');
        await run(`UPDATE walkin.observations SET position=p.n FROM jsonb_array_elements_text($1) WITH ORDINALITY p(id,n)
          WHERE observations.id=p.id::uuid AND session_id=$2`,[JSON.stringify(b.order),s.id]);
        await run('UPDATE walkin.capture_sessions SET revision=revision+1 WHERE id=$1',[s.id]);
        await run(`UPDATE walkin.captures SET status='pending',offset_m=NULL,decision_reason=NULL WHERE session_id=$1 AND status IN ('flagged','needs_review')`,[s.id]);
        await enqueue(run,s.id);
        await audit(run,user,'reorder',s.id,b.reason);
        return {id:s.id,revision:s.revision+1};
      }));
    });
}

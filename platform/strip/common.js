import {uuid,validate,reject,serialize} from '../validation.js';
import {document,contract} from '../contract.js';

export const conflict = message => reject(409,'survey_conflict',message);
export const required = async (run,sql,args=[])=>{
  const [row]=await run(sql,args);
  if(!row)reject(404,'not_found','Survey record unavailable.');
  return row;
};
export const audit=(run,user,action,subject,reason)=>run(
  'INSERT INTO walkin.survey_audit(actor,action,subject,reason) VALUES($1,$2,$3,$4)',[user.id,action,subject,reason]);
export const data=(res,row)=>res.json({data:Array.isArray(row)?row.map(serialize):serialize(row)});

export function register(router,guards) {
  return (method,path,summary,body,handler,extra={})=>{
    const group=path.split('/')[1];
    const auth=guards[group]||guards.consumer;
    const security=auth.security;
    document(method,'/api/v1'+path,{tag:'Road surveys',security,summary,body,...extra});
    const operationPath=('/api/v1'+path).replaceAll(':id','{id}');
    if(path.endsWith('/preview')||path.startsWith('/strip-images/')){
      contract.paths[operationPath].get.responses[200].content={'image/webp':{schema:{type:'string',format:'binary'}}};
    }
    if(method==='put' && path.endsWith('/file')){
      const operation=contract.paths[operationPath].put;
      const binary={schema:{type:'string',format:'binary'}};
      operation.requestBody={required:true,content:{'image/jpeg':binary,'image/png':binary}};
    }
    router[method](path,...auth.steps,async(req,res)=>{
      res.set('Cache-Control','private, no-store');
      if(req.params.id)req.params.id=uuid(req.params.id);
      if(body)req.body=validate(req.body,body);
      await handler(req,res);
    });
  };
}

// Only the admin has global visibility. Scoped reviewers cannot review their own work.
export async function authorize(run,user,market,manage=false) {
  if(user.role==='admin')return;
  const [scope]=await run('SELECT duty FROM walkin.staff_scopes WHERE user_id=$1 AND market_id=$2',[user.id,market]);
  if(!scope || (manage && scope.duty!=='city_manager')) reject(403,'market_scope','This market is outside your duties.');
}
export async function sessionFor(run,id,user,admin=false,lock=true) {
  const s=await required(run,`SELECT s.*,a.status AS assignment_status,r.market_id,r.length_m,r.path_points,r.strip_version,
    r.geometry_version AS current_geometry FROM walkin.capture_sessions s JOIN walkin.road_assignments a ON a.id=s.assignment_id
    JOIN walkin.roads r ON r.id=s.road_id WHERE s.id=$1`+(lock?' FOR UPDATE OF s,a':''),[id]);
  if(admin) {
    await authorize(run,user,s.market_id);
    if(user.id===s.collector_user_id)reject(403,'self_review','A different reviewer must decide this session.');
  } else if(s.collector_user_id!==user.id)reject(404,'not_found','Session unavailable.');
  if(s.assignment_status==='cancelled'||s.current_geometry!==s.geometry_version)conflict('Assignment cancelled or changed. Keep your offline work for review.');
  return s;
}
export async function captureFor(run,id,user,admin=false,lock=true) {
  const {session_id}=await required(run,'SELECT session_id FROM walkin.captures WHERE id=$1',[id]);
  const s=await sessionFor(run,session_id,user,admin,lock);
  const c=await required(run,'SELECT * FROM walkin.captures WHERE id=$1'+(lock?' FOR UPDATE':''),[id]);
  return {s,c};
}

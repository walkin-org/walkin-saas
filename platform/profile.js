import { randomBytes } from 'node:crypto';
import { endpoint, pageParameters } from './contract.js';
import { profileSchema, addressSchema } from './resources.js';
import { uuid, validate, pagination, pageResponse, serialize, reject, object, str, choice, snake } from './validation.js';

export function profileRoutes(router,model) {
  const route=endpoint(router,'/api/v1','consumerBearer','Android profile');
  const profile=async(userId,run=model.run)=>serialize(await model.required(`SELECT u.id,u.email,u.display_name,
    p.date_of_birth::text,p.avatar_key,p.location_label,p.locale,p.timezone,coalesce(p.push_enabled,false) AS push_enabled,
    coalesce(p.privacy_json,'{}') AS privacy_json FROM walkin.users u LEFT JOIN walkin.user_profiles p ON p.user_id=u.id WHERE u.id=$1`,[userId],run));
  route('get','/me','Your profile',async(req,res)=>res.json({data:await profile(req.platformUser.id)}));
  route('patch','/me','Update your profile and preferences',async(req,res)=>{
    const body=validate(req.body,profileSchema);
    if(!Object.keys(body).length) reject(422,'empty_patch','Supply at least one profile field.');
    if(body.dateOfBirth && body.dateOfBirth>new Date().toISOString().slice(0,10)) reject(422,'invalid_input','Date of birth must not be in the future.');
    // A profile may only reference storage objects under its own prefix.
    if(body.avatarKey && !(body.avatarKey.startsWith('users/'+req.platformUser.id+'/') && /^[A-Za-z0-9._\/-]+$/.test(body.avatarKey) && !body.avatarKey.includes('..'))) reject(422,'invalid_input','avatarKey must be a key under users/{your id}/.');
    if(body.timezone) {try{new Intl.DateTimeFormat('en',{timeZone:body.timezone});}catch{reject(422,'invalid_input','Invalid timezone.');}}
    const result=await model.transaction(async run=>{
      if(body.displayName) {
        await run('UPDATE walkin.users SET display_name=$1 WHERE id=$2',[body.displayName,req.platformUser.id]);
        await run('UPDATE users SET display_name=$1 WHERE id=$2',[body.displayName,req.user.id]);
      }
      const {displayName:_name,...values}=body;
      await model.upsertProfile(req.platformUser.id,values,run);
      return profile(req.platformUser.id,run);
    });res.json({data:result});
  },{body:profileSchema});
  route('get','/me/addresses','List your addresses',async(req,res)=>{
    const page=pagination(req.query);pageResponse(res,await model.run('SELECT * FROM walkin.user_addresses WHERE user_id=$1 ORDER BY is_default DESC,id LIMIT $2 OFFSET $3',[req.platformUser.id,page.limit+1,page.offset]),page);
  },{parameters:pageParameters});
  const addressWrite=patch=>async(req,res)=>{
    const body=validate(req.body,patch?{...addressSchema,required:[]}:addressSchema);
    if(!Object.keys(body).length) reject(422,'empty_patch','Supply at least one address field.');
    const row=await model.transaction(async run=>{
      await run('SELECT id FROM walkin.users WHERE id=$1 FOR UPDATE',[req.platformUser.id]);
      if(patch) await model.required('SELECT id FROM walkin.user_addresses WHERE id=$1 AND user_id=$2',[uuid(req.params.id),req.platformUser.id],run);
      if(body.isDefault) await run('UPDATE walkin.user_addresses SET is_default=false WHERE user_id=$1',[req.platformUser.id]);
      const fields=Object.keys(body),args=Object.values(body),cols=fields.map(snake);
      if(patch) {args.push(req.params.id,req.platformUser.id);return model.required(`UPDATE walkin.user_addresses SET ${cols.map((c,i)=>c+'=$'+(i+1)).join(',')} WHERE id=$${args.length-1} AND user_id=$${args.length} RETURNING *`,args,run);}
      args.push(req.platformUser.id);
      return(await run(`INSERT INTO walkin.user_addresses (${cols.join(',')},user_id) VALUES (${args.map((_,i)=>'$'+(i+1)).join(',')}) RETURNING *`,args))[0];
    });
    if(!patch) res.location('/api/v1/me/addresses/'+row.id);
    res.status(patch?200:201).json({data:serialize(row)});
  };
  route('post','/me/addresses','Create an address',addressWrite(false),{body:addressSchema,status:201});
  route('patch','/me/addresses/:id','Update your address',addressWrite(true),{body:{...addressSchema,required:[]}});
  route('delete','/me/addresses/:id','Delete your address',async(req,res)=>{
    await model.required('DELETE FROM walkin.user_addresses WHERE id=$1 AND user_id=$2 RETURNING id',[uuid(req.params.id),req.platformUser.id]);res.sendStatus(204);
  },{status:204});
  const consentBody=object({policy:choice('terms','privacy'),policyVersion:str(80)},['policy','policyVersion']);
  route('post','/me/consents','Record acceptance of a policy version',async(req,res)=>{
    const body=validate(req.body,consentBody);
    const row=await model.one(`INSERT INTO walkin.user_consents (user_id,policy,policy_version) VALUES ($1,$2,$3)
      ON CONFLICT (user_id,policy,policy_version) DO UPDATE SET policy=excluded.policy RETURNING policy,policy_version,accepted_at`,[req.platformUser.id,body.policy,body.policyVersion]);res.json({data:serialize(row)});
  },{body:consentBody});
  route('get','/me/consents','Your policy acceptances',async(req,res)=>{
    const page=pagination(req.query);pageResponse(res,await model.run('SELECT policy,policy_version,accepted_at FROM walkin.user_consents WHERE user_id=$1 ORDER BY policy,policy_version LIMIT $2 OFFSET $3',[req.platformUser.id,page.limit+1,page.offset]),page);
  },{parameters:pageParameters});
  const deviceBody=object({installationId:str(200),provider:choice('fcm','apns'),token:str(4096)},['installationId','provider','token']);
  route('post','/devices/register','Register your push installation (delivery requires a provider)',async(req,res)=>{
    const body=validate(req.body,deviceBody);
    const row=await model.one(`INSERT INTO walkin.push_devices (user_id,installation_id,provider,token) VALUES ($1,$2,$3,$4)
      ON CONFLICT (provider,installation_id) DO UPDATE SET token=excluded.token,updated_at=now(),revoked_at=NULL
      WHERE walkin.push_devices.user_id=excluded.user_id RETURNING id,installation_id,provider,updated_at`,[req.platformUser.id,body.installationId,body.provider,body.token]);
    if(!row) reject(409,'device_in_use','This installation belongs to another account.');
    res.json({data:serialize(row)});
  },{body:deviceBody});
  route('get','/devices','Your active installations (tokens excluded)',async(req,res)=>{
    const page=pagination(req.query);pageResponse(res,await model.run('SELECT id,installation_id,provider,updated_at FROM walkin.push_devices WHERE user_id=$1 AND revoked_at IS NULL ORDER BY id LIMIT $2 OFFSET $3',[req.platformUser.id,page.limit+1,page.offset]),page);
  },{parameters:pageParameters});
  route('delete','/devices/:id','Remove your installation',async(req,res)=>{
    await model.required('DELETE FROM walkin.push_devices WHERE id=$1 AND user_id=$2 RETURNING id',[uuid(req.params.id),req.platformUser.id]);res.sendStatus(204);
  },{status:204});
  route('get','/me/stats','Your recorded reward and referral totals',async(req,res)=>{
    const row=await model.one(`SELECT coalesce(sum(points_delta),0)::text AS points,count(DISTINCT activity_day)::integer AS activity_days,
      (SELECT count(*)::integer FROM walkin.user_referrals WHERE referrer_user_id=$1) AS referrals,
      (SELECT count(*)::integer FROM walkin.user_referrals WHERE referrer_user_id=$1 AND qualified_at IS NOT NULL) AS qualified_referrals
      FROM walkin.user_reward_events WHERE user_id=$1`,[req.platformUser.id]);res.json({data:serialize(row)});
  });
  route('get','/me/referral','Get or create your referral code',async(req,res)=>{
    const code=randomBytes(12).toString('hex');
    const row=await model.one(`INSERT INTO walkin.user_profiles (user_id,referral_code) VALUES ($1,$2)
      ON CONFLICT (user_id) DO UPDATE SET referral_code=coalesce(walkin.user_profiles.referral_code,excluded.referral_code) RETURNING referral_code`,[req.platformUser.id,code]);res.json({data:serialize(row)});
  });
  const referralBody=object({code:str(120)},['code']);
  route('post','/referral/redeem','Record one referral; reward qualification is managed separately',async(req,res)=>{
    const {code}=validate(req.body,referralBody);
    const referrer=await model.required('SELECT user_id FROM walkin.user_profiles WHERE lower(referral_code)=lower($1)',[code]);
    if(referrer.user_id===req.platformUser.id) reject(422,'self_referral','You cannot redeem your own code.');
    await model.run('INSERT INTO walkin.user_referrals (referred_user_id,referrer_user_id) VALUES ($1,$2)',[req.platformUser.id,referrer.user_id]);res.sendStatus(204);
  },{body:referralBody,status:204});
}

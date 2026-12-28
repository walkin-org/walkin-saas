import express from 'express';
import swaggerUi from 'swagger-ui-dist';
import { contract, document, pageParameters, queryParameter } from './contract.js';
import { object, str, bool, num, choice, nullable } from './validation.js';

function legacyDocumentation() {
  const credentials=object({email:str(254,{format:'email',example:'user@example.com'}),password:str(256,{minLength:12,format:'password'})},['email','password']);
  const staff=(method,path,summary,options={})=>document(method,'/api'+path,{tag:'Staff authentication and catalog',security:'staffCookie',summary,...options});
  const mobile=(method,path,summary,options={})=>document(method,'/api/mobile'+path,{tag:'Android authentication and storefronts',security:'consumerBearer',summary,...options});
  document('get','/api/health',{tag:'Health',summary:'Database readiness',security:null,response:{type:'object'}});
  staff('post','/login','Staff sign-in (sets browser cookie)',{body:credentials,security:null,response:{type:'object'}});
  staff('get','/me','Current staff identity',{response:{type:'object'}});
  staff('post','/password','Replace a temporary password, or change your password by also sending currentPassword',{body:object({password:credentials.properties.password,currentPassword:credentials.properties.password},['password']),status:204});
  staff('post','/password-reset','Email a one-time reset code (same answer for every address)',{body:object({email:credentials.properties.email},['email']),security:null,status:202,response:{type:'object'}});
  staff('post','/password-reset/confirm','Set a new password with the emailed reset code; ends every session',{body:object({token:str(32,{minLength:32}),password:credentials.properties.password},['token','password']),security:null,status:204});
  staff('post','/logout','End staff session',{body:object({}),status:204});
  mobile('post','/register','Register an Android consumer. With email delivery configured the answer is always 202 and the address must be confirmed before sign-in',{body:object({...credentials.properties,displayName:str(120)},['email','password']),security:null,status:201,response:{type:'object',properties:{id:{type:'string'},email:{type:'string'},verification:{type:'string'}}}});
  mobile('post','/verification','Resend the email confirmation link (same answer for every address)',{body:object({email:credentials.properties.email},['email']),security:null,status:202,response:{type:'object'}});
  mobile('post','/login','Get a consumer bearer token',{body:credentials,security:null,response:{type:'object',properties:{accessToken:{type:'string'},expiresAt:{type:'string',format:'date-time'}}}});
  mobile('get','/me','Current consumer login identity',{response:{type:'object'}});
  mobile('post','/password','Change password and revoke all consumer sessions',{body:object({currentPassword:credentials.properties.password,newPassword:credentials.properties.password},['currentPassword','newPassword']),status:204});
  mobile('post','/logout','Revoke the current bearer token',{body:object({}),status:204});
  staff('get','/admin/overview','Runtime metrics and health',{response:{type:'object'}});
  staff('get','/admin/logs','Recent request logs',{parameters:[queryParameter('errors',bool)],response:{type:'array',items:{type:'object'}}});
  staff('get','/admin/audit','Security audit trail, newest first',{parameters:[queryParameter('limit',{type:'integer',minimum:1,maximum:500,default:100}),queryParameter('offset',{type:'integer',minimum:0})],response:{type:'array',items:{type:'object'}}});
  staff('get','/admin/collectors','List collectors',{response:{type:'array',items:{type:'object'}}});
  staff('post','/admin/collectors','Email a collector invitation (requires SMTP)',{body:object({email:credentials.properties.email,displayName:str(120)},['email']),status:201,response:{type:'object'}});
  staff('patch','/admin/collectors/:email','Change name or access; a new email moves a waiting invitation',{body:object({disabled:bool,displayName:str(120,{minLength:0}),email:credentials.properties.email}),response:{type:'object'}});
  staff('delete','/admin/collectors/:email','Remove an invitation, or a collector without shops or surveys',{status:204});
  staff('post','/admin/collectors/:email/invitation','Send a waiting invitation again with a new password',{body:object({}),response:{type:'object'}});
  // Email is the one non-UUID staff path identifier.
  for(const [path,method] of [['','patch'],['','delete'],['/invitation','post']]) contract.paths['/api/admin/collectors/{email}'+path][method].parameters[0].schema={type:'string',format:'email'};
  const placement=nullable(object({roadId:str(100),side:choice('left','right'),offsetM:num(0,1000000),frontageM:num(0.01,1000000)},['roadId','side','offsetM','frontageM']));
  const storefront=object({name:str(120),market:str(120),landmark:str(300,{minLength:0}),photo:str(7000000,{description:'Base64 JPEG/PNG bytes, at most 5 MiB decoded.'}),placement},['name','market']);
  for(const [method,path,summary,options] of [
    ['get','/storefronts','Search captured storefronts',{parameters:['q','filter','sort','limit','cursor','road'].map(name=>queryParameter(name)),response:{type:'object'}}],
    ['post','/storefronts','Capture a storefront',{body:storefront,status:201}],
    ['get','/storefronts/:id','Storefront details',{}],
    ['put','/storefronts/:id','Update a storefront',{body:storefront}],
    ['delete','/storefronts/:id','Archive a storefront',{status:204}],
    ['get','/storefronts/:id/photo','Storefront image',{parameters:[queryParameter('size')]}],
    ['get','/roads','List straight market roads',{response:{type:'array',items:{type:'object'}}}],
    ['post','/roads','Create a straight market road',{body:object({market:str(120),area_type:choice('business_market','shopping_area'),name:str(120),start_label:str(120),end_label:str(120),length_m:num(0.01,1000000)},['market','area_type','name','start_label','end_label','length_m']),status:201}],
  ]) staff(method,path,summary,options);
  mobile('get','/storefronts','Paginated storefront feed',{parameters:[...pageParameters,queryParameter('q'),queryParameter('cursor')],response:{type:'object'}});
  for(const path of ['/storefronts/:id','/storefronts/:id/photo','/roads','/roads/:roadId/map']) mobile('get',path,'Read Android storefront catalog',{response:{type:'object'},...(path.endsWith('/photo')&&{parameters:[queryParameter('size')]})});
  for(const path of ['/api/storefronts/{id}/photo','/api/mobile/storefronts/{id}/photo']) {
    contract.paths[path].get.responses[200]={description:'Image bytes',content:{'image/jpeg':{schema:{type:'string',format:'binary'}},'image/png':{schema:{type:'string',format:'binary'}},'image/webp':{schema:{type:'string',format:'binary'}}}};
  }
  // Legacy IDs include demo slugs as well as UUIDs.
  for(const [path,methods] of Object.entries(contract.paths)) if(!path.startsWith('/api/v1/')) for(const operation of Object.values(methods)) {
    for(const parameter of operation.parameters) if(parameter.in==='path' && parameter.name!=='email') parameter.schema={type:'string'};
  }
}

export function documentationRoutes() {
  legacyDocumentation();
  const router=express.Router({strict:true});
  router.get('/openapi.json',(_req,res)=>res.json(contract));
  router.get('/docs',(_req,res)=>res.redirect('/api/docs/'));
  router.get('/docs/',(_req,res)=>{
    res.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    res.type('html').send('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Walkin API testing</title><link rel="stylesheet" href="/api/docs/assets/swagger-ui.css"></head><body><div id="swagger-ui"></div><script src="/api/docs/assets/swagger-ui-bundle.js"></script><script src="/api/docs/init.js"></script></body></html>');
  });
  router.get('/docs/init.js',(_req,res)=>res.type('js').send("SwaggerUIBundle({url:'/api/openapi.json',dom_id:'#swagger-ui',deepLinking:true,withCredentials:true,persistAuthorization:false,validatorUrl:null,tryItOutEnabled:true});"));
  router.use('/docs/assets',express.static(swaggerUi.getAbsoluteFSPath(),{index:false}));
  return router;
}

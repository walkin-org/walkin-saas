import express from 'express';
import { endpoint, pageParameters, queryParameter, dataResponse, listResponse } from './contract.js';
import { resources, resourceSchema, resourceResponse } from './resources.js';
import { uuid, validate, pagination, pageResponse, serialize, reject, object, id, bool, str, choice, queryText } from './validation.js';

export function adminRoutes(model) {
  const router = express.Router();
  const route = endpoint(router, '/api/v1/admin', 'staffCookie', 'Administration');
  route('get', '/overview', 'Catalog and collection counts', async (_req, res) => {
    const row = await model.one(`SELECT (SELECT count(*)::integer FROM walkin.markets) AS markets,
      (SELECT count(*)::integer FROM walkin.shops) AS shops, (SELECT count(*)::integer FROM walkin.shop_products) AS products,
      (SELECT count(*)::integer FROM walkin.data_collections WHERE validation_data IS NULL) AS pending_collections`);
    res.json({ data: serialize(row) });
  });
  route('get', '/users', 'List platform identities (no credentials)', async (req, res) => {
    const page = pagination(req.query);
    // Sign-in accounts are the authority, so a consumer who has never used /api/v1 is still listed.
    const rows = await model.run(`SELECT * FROM (
      SELECT a.id,a.email,a.display_name,CASE a.role WHEN 'admin' THEN 'super_admin' WHEN 'collector' THEN 'volunteer' ELSE 'user' END AS role,a.disabled=1 AS disabled FROM users a
      UNION ALL
      SELECT u.id::text,u.email,u.display_name,r.tag,false FROM walkin.users u JOIN walkin.roles r ON r.id=u.role_id
        WHERE NOT EXISTS (SELECT 1 FROM users a WHERE a.email=lower(u.email))
      ) identities ORDER BY id LIMIT $1 OFFSET $2`, [page.limit+1,page.offset]);
    pageResponse(res, rows, page);
  }, { parameters: pageParameters });
  route('patch','/users/:id/access','Enable or disable a linked consumer; disabling revokes sessions',async(req,res)=>{
    const {disabled}=validate(req.body,object({disabled:bool},['disabled']));
    const row=await model.transaction(async run=>{
      const target=uuid(req.params.id);
      const account=await model.required(`UPDATE users a SET disabled=$1 WHERE a.role='consumer'
        AND (a.id=$2 OR a.email=(SELECT lower(u.email) FROM walkin.users u WHERE u.id=$3::uuid)) RETURNING a.id,a.email`,[Number(disabled),target,target],run);
      if(disabled) await run('DELETE FROM mobile_sessions WHERE user_id=$1',[account.id]);
      return {id:req.params.id,email:account.email,disabled};
    });res.json({data:row});
  },{body:object({disabled:bool},['disabled'])});
  for (const [name, resource] of Object.entries(resources)) {
    const response=dataResponse(resourceResponse(resource));
    const parameters = [...pageParameters, queryParameter('q')];
    for (const key of ['marketId','shopId','roadId']) if (resource.fields[key]) parameters.push(queryParameter(key, id()));
    route('get', '/' + name, `List ${name}`, async (req,res) => {
      const page = pagination(req.query);
      const clauses = [];
      const args = [];
      if (req.query.q !== undefined) {
        if (!resource.fields.name) reject(400,'invalid_query','This resource does not support text search.');
        args.push('%' + queryText(req.query.q).replace(/[!%_]/g, '!$&') + '%');
        clauses.push(`name ILIKE $${args.length} ESCAPE '!'`);
      }
      for (const [key,col] of [['marketId','market_id'],['shopId','shop_id'],['roadId','road_id']]) {
        if (req.query[key] !== undefined && resource.fields[key]) { args.push(uuid(req.query[key])); clauses.push(`${col}=$${args.length}`); }
      }
      args.push(page.limit+1,page.offset);
      const rows = await model.run(`SELECT * FROM walkin.${resource.table}${clauses.length ? ' WHERE '+clauses.join(' AND ') : ''} ORDER BY id LIMIT $${args.length-1} OFFSET $${args.length}`,args);
      pageResponse(res,rows,page);
    }, { parameters: parameters.filter(p => p.name !== 'q' || resource.fields.name), response:listResponse(resourceResponse(resource)) });
    route('get', `/${name}/:id`, `Get ${name} record`, async (req,res) => {
      res.json({ data: serialize(await model.required(`SELECT * FROM walkin.${resource.table} WHERE id=$1`,[uuid(req.params.id)])) });
    },{response});
    const write = patch => async (req,res) => {
      const data = validate(req.body,resourceSchema(resource,patch));
      if (data.timezone) {
        try { new Intl.DateTimeFormat('en',{timeZone:data.timezone}); } catch { reject(422,'invalid_input','Invalid timezone.'); }
      }
      const result = await model.write(resource,data,patch ? uuid(req.params.id) : null);
      if (!patch) res.location(`/api/v1/admin/${name}/${result.id}`);
      res.status(patch ? 200 : 201).json({data:result});
    };
    route('post', '/' + name, `Create ${name} record`, write(false), {body:resourceSchema(resource),status:201,response});
    if (!resource.immutable) {
      route('patch', `/${name}/:id`, `Update ${name} record`, write(true), {body:resourceSchema(resource,true),response});
      route('delete', `/${name}/:id`, resource.archive ? `Archive ${name} record` : `Delete unused ${name} record`, async (req,res) => {
        const sql = resource.archive ? `UPDATE walkin.${resource.table} SET ${resource.archive === true ? "status='archived'" : 'is_active=false'} WHERE id=$1 RETURNING id` : `DELETE FROM walkin.${resource.table} WHERE id=$1 RETURNING id`;
        await model.required(sql,[uuid(req.params.id)]);
        res.sendStatus(204);
      }, {status:204});
    }
  }
  route('put','/shops/:id/categories','Replace shop categories',async (req,res) => {
    const { categoryIds } = validate(req.body,object({ categoryIds: {type:'array',items:id(),maxItems:50} },['categoryIds']));
    const shopId = uuid(req.params.id);
    await model.transaction(async run => {
      await model.required('SELECT id FROM walkin.shops WHERE id=$1 FOR UPDATE',[shopId],run);
      await run('DELETE FROM walkin.shop_categories WHERE shop_id=$1',[shopId]);
      for (const categoryId of new Set(categoryIds)) await run('INSERT INTO walkin.shop_categories (shop_id,category_id) VALUES ($1,$2)',[shopId,categoryId]);
    });
    res.sendStatus(204);
  },{body:object({categoryIds:{type:'array',items:id(),maxItems:50}},['categoryIds']),status:204});

  route('get','/data-collections','Review submitted collection evidence',async (req,res) => {
    const page = pagination(req.query);
    const state = req.query.state || 'pending';
    if (!['pending','approved','rejected','all'].includes(state)) reject(400,'invalid_query','Invalid review state.');
    const condition = {pending:'validation_data IS NULL',approved:'validation_data=true',rejected:'validation_data=false',all:'true'}[state];
    pageResponse(res,await model.run(`SELECT * FROM walkin.data_collections WHERE ${condition} ORDER BY submitted_at DESC,id LIMIT $1 OFFSET $2`,[page.limit+1,page.offset]),page);
  },{parameters:[...pageParameters,queryParameter('state',choice('pending','approved','rejected','all'))]});
  route('get','/data-collections/:id','Inspect immutable submitted evidence',async(req,res)=>{
    res.json({data:serialize(await model.required('SELECT * FROM walkin.data_collections WHERE id=$1',[uuid(req.params.id)]))});
  });
  const reviewSchema = object({ approved:bool, errors:{type:'array',items:object({code:str(80),message:str(1000)},['code','message']),maxItems:50} },['approved']);
  route('post','/data-collections/:id/review','Make a final validation decision on pending evidence',async (req,res) => {
    const body = validate(req.body,reviewSchema);
    if (body.approved && body.errors?.length || !body.approved && !body.errors?.length) reject(422,'invalid_input','Rejections require errors; approvals must have no errors.');
    const result = await model.transaction(async run => {
      const record = await model.required('SELECT * FROM walkin.data_collections WHERE id=$1 FOR UPDATE',[uuid(req.params.id)],run);
      if (record.validation_data !== null) reject(409,'already_reviewed','Evidence already has a final decision.');
      return (await run('UPDATE walkin.data_collections SET validation_data=$1,error_logs_validation=$2,validated_at=now() WHERE id=$3 RETURNING *',[body.approved,JSON.stringify(body.errors || []),record.id]))[0];
    });
    res.json({data:serialize(result)});
  },{body:reviewSchema});
  router.use((_req,_res)=>reject(404,'not_found','Admin route not found.'));
  return router;
}

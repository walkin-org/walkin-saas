import express from 'express';
import { endpoint, pageParameters } from './contract.js';
import { uuid, validate, pagination, pageResponse, serialize, reject, object, id, obj, choice } from './validation.js';

export function collectorRoutes(model) {
  const router=express.Router();
  const route=endpoint(router,'/api/v1/collector','staffCookie','Collector evidence');
  const body=object({shopId:id(),collectionType:choice('image','shop_data'),shopImageId:id(),shopData:obj},['shopId','collectionType']);
  route('get','/submissions','List your immutable submissions',async(req,res)=>{
    const page=pagination(req.query);pageResponse(res,await model.run('SELECT * FROM walkin.data_collections WHERE collector_user_id=$1 ORDER BY submitted_at DESC,id LIMIT $2 OFFSET $3',[req.platformUser.id,page.limit+1,page.offset]),page);
  },{parameters:pageParameters});
  route('get','/submissions/:id','Read your immutable submission and validation result',async(req,res)=>{
    res.json({data:serialize(await model.required('SELECT * FROM walkin.data_collections WHERE id=$1 AND collector_user_id=$2',[uuid(req.params.id),req.platformUser.id]))});
  });
  // Image capture submission is intentionally admin-managed until capture ownership exists in the schema.
  route('post','/submissions','Submit shop-data evidence for administrator validation',async(req,res)=>{
    const values=validate(req.body,body);
    if(values.collectionType!=='shop_data' || values.shopImageId || !values.shopData) reject(422,'invalid_input','Supply collectionType=shop_data and shopData. Image capture ownership is not yet supported.');
    await model.visible('shop',values.shopId);
    // Unreviewed evidence is capped per collector so one account cannot fill the review queue.
    const [{pending}]=await model.run('SELECT count(*)::integer AS pending FROM walkin.data_collections WHERE collector_user_id=$1 AND validation_data IS NULL',[req.platformUser.id]);
    if(pending>=200) reject(429,'review_queue_full','You have 200 submissions awaiting review. Wait for an administrator to review them.');
    const row=await model.one(`INSERT INTO walkin.data_collections (collector_user_id,shop_id,collection_type,shop_data_json)
      VALUES ($1,$2,'shop_data',$3) RETURNING *`,[req.platformUser.id,values.shopId,JSON.stringify(values.shopData)]);
    res.location('/api/v1/collector/submissions/'+row.id).status(201).json({data:serialize(row)});
  },{body:{...body,properties:{shopId:id(),collectionType:{type:'string',enum:['shop_data']},shopData:obj},required:['shopId','collectionType','shopData']},status:201});
  router.use((_req,_res)=>reject(404,'not_found','Collector route not found.'));
  return router;
}

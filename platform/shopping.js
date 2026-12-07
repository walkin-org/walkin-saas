import { randomBytes } from 'node:crypto';
import { endpoint, pageParameters } from './contract.js';
import { collectionSchema, placeSchema } from './resources.js';
import { digest, visibleProduct, visibleShop } from './model.js';
import { uuid, validate, pagination, pageResponse, serialize, reject, object, id, integer } from './validation.js';

export function shoppingRoutes(router, model) {
  const route = endpoint(router,'/api/v1','consumerBearer','Android shopping');
  route('get','/basket','Basket with current availability and totals per currency',async(req,res)=>{
    const rows = await model.run(`SELECT b.product_id,b.quantity,p.name,p.shop_id,p.currency,p.quantity_available,
      coalesce(p.sale_price_minor,p.price_minor) AS unit_price_minor,
      b.quantity*coalesce(p.sale_price_minor,p.price_minor)::numeric AS line_total_minor,
      (${visibleProduct}) AS visible FROM walkin.basket_items b JOIN walkin.shop_products p ON p.id=b.product_id
      WHERE b.user_id=$1 ORDER BY b.product_id`,[req.platformUser.id]);
    const totals={};
    const items=rows.map(({visible,...row})=>{
      // A product that was unpublished after it was added keeps its place in the basket, but
      // none of its current (possibly draft) details are returned.
      if(!visible) return {...serialize({product_id:row.product_id,quantity:row.quantity,name:null,shop_id:null,currency:null,quantity_available:null,unit_price_minor:null,line_total_minor:null}),available:false};
      const available=row.quantity_available===null || BigInt(row.quantity)<=BigInt(row.quantity_available);
      if(available) totals[row.currency]=(BigInt(totals[row.currency] || 0)+BigInt(row.line_total_minor)).toString();
      return {...serialize(row),available};
    });
    res.json({data:{items,totals}});
  });
  const basketBody=object({productId:id(),quantity:integer(1,10000)},['productId','quantity']);
  route('put','/basket/items','Set product quantity (idempotent; does not reserve stock)',async(req,res)=>{
    const body=validate(req.body,basketBody);
    const row=await model.transaction(async run=>{
      await run('SELECT id FROM walkin.users WHERE id=$1 FOR UPDATE',[req.platformUser.id]);
      const product=await model.visible('product',body.productId,run);
      if(product.quantity_available!==null && BigInt(body.quantity)>BigInt(product.quantity_available)) reject(409,'insufficient_stock','Quantity exceeds current stock.');
      const [{count}]=await run('SELECT count(*) FROM walkin.basket_items WHERE user_id=$1 AND product_id<>$2',[req.platformUser.id,body.productId]);
      if(Number(count)>=100) reject(409,'basket_full','Basket is limited to 100 distinct products.');
      return (await run(`INSERT INTO walkin.basket_items (user_id,product_id,quantity) VALUES ($1,$2,$3)
        ON CONFLICT (user_id,product_id) DO UPDATE SET quantity=excluded.quantity,updated_at=now() RETURNING product_id,quantity,updated_at`,[req.platformUser.id,body.productId,body.quantity]))[0];
    });
    res.json({data:serialize(row)});
  },{body:basketBody});
  route('delete','/basket/items/:id','Remove a product from your basket',async(req,res)=>{
    await model.run('DELETE FROM walkin.basket_items WHERE user_id=$1 AND product_id=$2',[req.platformUser.id,uuid(req.params.id)]);res.sendStatus(204);
  },{status:204});
  route('delete','/basket','Clear your basket',async(req,res)=>{await model.run('DELETE FROM walkin.basket_items WHERE user_id=$1',[req.platformUser.id]);res.sendStatus(204);},{status:204});

  for(const [path,table,key,kind] of [['follows','shop_follows','shop_id','shop'],['favorites','product_favorites','product_id','product']]) {
    route('get','/'+path,`List your ${path}`,async(req,res)=>{
      const page=pagination(req.query);
      const join=kind==='shop'?`JOIN walkin.shops s ON s.id=x.shop_id WHERE ${visibleShop}`:`JOIN walkin.shop_products p ON p.id=x.product_id WHERE ${visibleProduct}`;
      pageResponse(res,await model.run(`SELECT x.${key},x.created_at,${kind==='shop'?'s':'p'}.name FROM walkin.${table} x ${join} AND x.user_id=$1 ORDER BY x.${key} LIMIT $2 OFFSET $3`,[req.platformUser.id,page.limit+1,page.offset]),page);
    },{parameters:pageParameters});
    const resource=kind==='shop'?'shops':'products',action=kind==='shop'?'follow':'favorite';
    route('post',`/${resource}/:id/${action}`,`Add ${action}`,async(req,res)=>{
      const target=uuid(req.params.id);await model.visible(kind,target);
      await model.run(`INSERT INTO walkin.${table} (user_id,${key}) VALUES ($1,$2) ON CONFLICT DO NOTHING`,[req.platformUser.id,target]);res.sendStatus(204);
    },{status:204});
    route('delete',`/${resource}/:id/${action}`,`Remove ${action}`,async(req,res)=>{
      await model.run(`DELETE FROM walkin.${table} WHERE user_id=$1 AND ${key}=$2`,[req.platformUser.id,uuid(req.params.id)]);res.sendStatus(204);
    },{status:204});
  }
  route('get','/collections','List your named collections',async(req,res)=>{
    const page=pagination(req.query);
    pageResponse(res,await model.run("SELECT id,name,kind,visibility,created_at FROM walkin.collections WHERE user_id=$1 AND kind='named' ORDER BY created_at DESC,id LIMIT $2 OFFSET $3",[req.platformUser.id,page.limit+1,page.offset]),page);
  },{parameters:pageParameters});
  route('post','/collections','Create a private collection',async(req,res)=>{
    const {name}=validate(req.body,collectionSchema);
    const row=await model.one('INSERT INTO walkin.collections (user_id,name) VALUES ($1,$2) RETURNING id,name,kind,visibility,created_at',[req.platformUser.id,name]);
    res.location('/api/v1/collections/'+row.id).status(201).json({data:serialize(row)});
  },{body:collectionSchema,status:201});
  route('patch','/collections/:id','Rename your collection',async(req,res)=>{
    const {name}=validate(req.body,collectionSchema);
    const row=await model.required("UPDATE walkin.collections SET name=$1 WHERE id=$2 AND user_id=$3 AND kind='named' RETURNING id,name,kind,visibility,created_at",[name,uuid(req.params.id),req.platformUser.id]);
    res.json({data:serialize(row)});
  },{body:collectionSchema});
  route('delete','/collections/:id','Delete your named collection',async(req,res)=>{
    await model.required("DELETE FROM walkin.collections WHERE id=$1 AND user_id=$2 AND kind='named' RETURNING id",[uuid(req.params.id),req.platformUser.id]);res.sendStatus(204);
  },{status:204});
  route('post','/collections/:id/share','Create or rotate the secret collection link',async(req,res)=>{
    const token=randomBytes(24).toString('base64url');
    await model.required("UPDATE walkin.collections SET visibility='shared',share_token_hash=$1 WHERE id=$2 AND user_id=$3 AND kind='named' RETURNING id",[digest(token),uuid(req.params.id),req.platformUser.id]);
    res.json({data:{shareUrl:'/api/v1/shared/collections/'+token}});
  });
  route('delete','/collections/:id/share','Revoke the shared link',async(req,res)=>{
    await model.required("UPDATE walkin.collections SET visibility='private',share_token_hash=NULL WHERE id=$1 AND user_id=$2 AND kind='named' RETURNING id",[uuid(req.params.id),req.platformUser.id]);res.sendStatus(204);
  },{status:204});
  async function saved(userId, run=model.run) {
    return (await run(`INSERT INTO walkin.collections (user_id,name,kind) VALUES ($1,'Saved','saved')
      ON CONFLICT (user_id) WHERE kind='saved' DO UPDATE SET user_id=excluded.user_id RETURNING *`,[userId]))[0];
  }
  for(const isSaved of [false,true]) {
    const path=isSaved?'/saved':'/collections/:id/places';
    const getCollection=async(req,run,lock=false)=>isSaved? saved(req.platformUser.id,run):model.ownedCollection(req.platformUser.id,uuid(req.params.id),run,lock);
    const read=async(req,res)=>{
      const collection=await getCollection(req,model.run);
      await collectionItems(model,collection,req,res);
    };
    route('get',path,'List your saved places',read,{parameters:pageParameters});
    if(!isSaved) route('get','/collections/:id','Get your collection and its places',read,{parameters:pageParameters});
    route('post',path,'Save a published market or shop',async(req,res)=>{
      const body=validate(req.body,placeSchema);
      if(Boolean(body.marketId)===Boolean(body.shopId)) reject(422,'invalid_input','Provide exactly one marketId or shopId.');
      const result=await model.transaction(async run=>{
        const collection=await getCollection(req,run,true);
        await model.visible(body.marketId?'market':'shop',body.marketId||body.shopId,run);
        const target=body.marketId?'market_id':'shop_id';
        return (await run(`INSERT INTO walkin.collection_items (collection_id,${target}) VALUES ($1,$2)
          ON CONFLICT (collection_id,${target}) DO UPDATE SET ${target}=excluded.${target} RETURNING *`,[collection.id,body.marketId||body.shopId]))[0];
      });res.json({data:serialize(result)});
    },{body:placeSchema});
    route('delete',path+'/:itemId','Remove a saved place by collection item ID',async(req,res)=>{
      await model.transaction(async run=>{
        const collection=await getCollection(req,run,true);
        await model.required('DELETE FROM walkin.collection_items WHERE id=$1 AND collection_id=$2 RETURNING id',[uuid(req.params.itemId),collection.id],run);
      });res.sendStatus(204);
    },{status:204});
  }
}

async function collectionItems(model,collection,req,res) {
  const page=pagination(req.query);
  const rows=await model.run(`SELECT ci.id,ci.market_id,ci.shop_id,ci.created_at,coalesce(m.name,s.name) AS name
    FROM walkin.collection_items ci LEFT JOIN walkin.markets m ON m.id=ci.market_id LEFT JOIN walkin.shops s ON s.id=ci.shop_id
    WHERE ci.collection_id=$1 AND ((m.id IS NOT NULL AND m.status='published') OR (s.id IS NOT NULL AND ${visibleShop}))
    ORDER BY ci.created_at DESC,ci.id LIMIT $2 OFFSET $3`,[collection.id,page.limit+1,page.offset]);
  const hasMore=rows.length>page.limit;
  res.json({data:{id:collection.id,name:collection.name,visibility:collection.visibility,items:rows.slice(0,page.limit).map(serialize)},page:{...page,hasMore,nextOffset:hasMore?page.offset+page.limit:null}});
}
export function sharedCollectionRoute(router,model) {
  const route=endpoint(router,'/api/v1',null,'Shared collections');
  route('get','/shared/collections/:token','Read a collection using its secret link',async(req,res)=>{
    if(!/^[\w-]{32}$/.test(req.params.token)) reject(404,'not_found','Collection not found.');
    const collection=await model.required("SELECT id,name,visibility FROM walkin.collections WHERE share_token_hash=$1 AND visibility='shared'",[digest(req.params.token)]);
    await collectionItems(model,collection,req,res);
  },{parameters:pageParameters});
}

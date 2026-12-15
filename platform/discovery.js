import { endpoint, pageParameters, queryParameter } from './contract.js';
import { visibleShop, visibleProduct } from './model.js';
import { uuid, pagination, pageResponse, serialize, reject, queryText, id } from './validation.js';

// Consumer responses name their columns, so a column added to a table later is not exposed by accident.
const marketColumns='m.id,m.name,m.city,m.area,m.latitude,m.longitude,m.timezone,m.cover_image_key,m.status';
export function discoveryRoutes(router, model) {
  const route = endpoint(router, '/api/v1', 'consumerBearer', 'Android discovery');
  const geoParams = ['lat','lng','radius'].map(name => queryParameter(name,{type:'number'}));
  function coordinates(query, required = false) {
    if (query.lat === undefined && query.lng === undefined && !required) {
      if (query.radius !== undefined) reject(400,'invalid_query','radius requires lat and lng.');
      return null;
    }
    const values = [query.lat,query.lng,query.radius ?? '10'];
    if (values.some(v => typeof v !== 'string' || !v.trim() || !Number.isFinite(Number(v)))) reject(400,'invalid_query','Supply numeric lat, lng and radius in km.');
    const [lat,lng,radius] = values.map(Number);
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180 || radius <= 0 || radius > 200) reject(400,'invalid_query','Coordinates or radius are out of range.');
    return [lat,lng,radius];
  }
  const rush = (alias,kind) => `(SELECT jsonb_build_object('level',ro.level,'sourceKind',ro.source_kind,'sourceLabel',ro.source_label,'observedAt',ro.observed_at,'expiresAt',ro.expires_at)
    FROM walkin.rush_observations ro WHERE ro.${kind}_id=${alias}.id AND ro.observed_at<=now() AND (ro.expires_at IS NULL OR ro.expires_at>now()) ORDER BY ro.observed_at DESC,ro.id DESC LIMIT 1)`;
  const marketList = (nearby = false, lowRush = false) => async (req,res) => {
    const page = pagination(req.query), geo = coordinates(req.query,nearby);
    const args = [];
    let distance = 'NULL::double precision';
    if (geo) {
      args.push(...geo);
      distance = '6371 * 2 * asin(sqrt(least(1.0, greatest(0.0, power(sin(radians(m.latitude-$1)/2),2)+cos(radians($1))*cos(radians(m.latitude))*power(sin(radians(m.longitude-$2)/2),2)))))';
    }
    args.push('%'+queryText(req.query.q).replace(/[!%_]/g,'!$&')+'%');
    const qIndex = args.length;
    args.push(page.limit+1,page.offset);
    const rows = await model.run(`SELECT * FROM (SELECT ${marketColumns},${distance} AS distance_km,${rush('m','market')} AS rush FROM walkin.markets m WHERE m.status='published' AND m.name ILIKE $${qIndex} ESCAPE '!') found
      WHERE true ${geo ? 'AND distance_km <= $3' : ''} ${lowRush ? "AND rush->>'level'='low'" : ''}
      ORDER BY ${geo ? 'distance_km,' : ''} id LIMIT $${args.length-1} OFFSET $${args.length}`,args);
    pageResponse(res,rows,page);
  };
  const marketParams = [...pageParameters,...geoParams,queryParameter('q')];
  route('get','/markets','Browse published markets',marketList(),{parameters:marketParams});
  route('get','/markets/nearby','Markets within a radius in kilometres',marketList(true),{parameters:marketParams});
  route('get','/markets/low-rush','Markets with a current low-rush observation',marketList(false,true),{parameters:marketParams});
  route('get','/markets/:id','Market detail and published shop count',async (req,res) => {
    const row = await model.required(`SELECT ${marketColumns},${rush('m','market')} AS rush,
      (SELECT count(*) FROM walkin.shops s JOIN walkin.roads r ON r.id=s.road_id WHERE r.market_id=m.id AND s.status='published') AS shop_count
      FROM walkin.markets m WHERE m.id=$1 AND m.status='published'`,[uuid(req.params.id)]);
    res.json({data:serialize(row)});
  });
  route('get','/markets/:id/map','Paginated shop anchors and roads for a published market',async (req,res) => {
    const marketId = uuid(req.params.id), page = pagination(req.query);
    await model.visible('market',marketId);
    const roads = await model.run('SELECT id,name,location,latitude,longitude,market_id,strip_version,start_label,end_label,length_m FROM walkin.roads WHERE market_id=$1 ORDER BY id LIMIT $2 OFFSET $3',[marketId,page.limit+1,page.offset]);
    const shops = await model.run(`SELECT s.id,s.name,s.road_id,s.shop_no,s.order_in_map,s.latitude,s.longitude,s.cover_image_key FROM walkin.shops s JOIN walkin.roads r ON r.id=s.road_id WHERE r.market_id=$1 AND ${visibleShop} ORDER BY s.id LIMIT $2 OFFSET $3`,[marketId,page.limit+1,page.offset]);
    const hasMore = roads.length>page.limit || shops.length>page.limit;
    res.json({data:{roads:roads.slice(0,page.limit).map(serialize),shops:shops.slice(0,page.limit).map(serialize)},page:{...page,hasMore,nextOffset:hasMore?page.offset+page.limit:null}});
  },{parameters:pageParameters});
  route('get','/markets/:id/streetview','Latest published scene manifest',async (req,res) => {
    const marketId = uuid(req.params.id);
    await model.visible('market',marketId);
    res.json({data:serialize(await model.required('SELECT id,market_id,revision,render_mode,layout_key,manifest_json,published_at FROM walkin.market_scenes WHERE market_id=$1 ORDER BY revision DESC LIMIT 1',[marketId]))});
  });
  route('get','/categories','Browse categories',async (req,res) => {
    const page = pagination(req.query);
    pageResponse(res,await model.run('SELECT id,code,name FROM walkin.categories ORDER BY name,id LIMIT $1 OFFSET $2',[page.limit+1,page.offset]),page);
  },{parameters:pageParameters});
  const shops = (popular = false) => async (req,res) => {
    const page = pagination(req.query), args = [], where = [visibleShop];
    if (req.params.id) { const marketId=uuid(req.params.id); await model.visible('market',marketId); args.push(marketId); where.push(`s.road_id IN (SELECT id FROM walkin.roads WHERE market_id=$${args.length})`); }
    if (req.query.categoryId) {args.push(uuid(req.query.categoryId)); where.push(`EXISTS (SELECT 1 FROM walkin.shop_categories sc WHERE sc.shop_id=s.id AND sc.category_id=$${args.length})`);}
    args.push('%'+queryText(req.query.q).replace(/[!%_]/g,'!$&')+'%'); where.push(`s.name ILIKE $${args.length} ESCAPE '!'`);
    args.push(page.limit+1,page.offset);
    pageResponse(res,await model.run(`SELECT s.id,s.name,s.road_id,s.description,s.address,s.latitude,s.longitude,s.price_level,s.rating,s.rating_count,s.cover_image_key,${rush('s','shop')} AS rush FROM walkin.shops s WHERE ${where.join(' AND ')} ORDER BY ${popular?'s.rating DESC NULLS LAST,s.rating_count DESC,':''}s.id LIMIT $${args.length-1} OFFSET $${args.length}`,args),page);
  };
  const shopParams = [...pageParameters,queryParameter('q'),queryParameter('categoryId',id())];
  route('get','/shops','Browse published shops',shops(),{parameters:shopParams});
  route('get','/shops/popular','Published shops ranked by sourced rating',shops(true),{parameters:shopParams});
  route('get','/markets/:id/shops','Published shops in a market',shops(),{parameters:shopParams});
  route('get','/shops/:id','Public shop details',async (req,res) => {
    const row = await model.required(`SELECT s.id,s.name,s.road_id,s.shop_no,s.opening_hours_json,s.latitude,s.longitude,s.description,s.address,s.phone,s.price_level,s.cover_image_key,s.avatar_image_key,s.rating,s.rating_count,s.rating_source,${rush('s','shop')} AS rush,
      (SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'code',c.code,'name',c.name)),'[]') FROM walkin.categories c JOIN walkin.shop_categories sc ON sc.category_id=c.id WHERE sc.shop_id=s.id) AS categories
      FROM walkin.shops s WHERE s.id=$1 AND ${visibleShop}`,[uuid(req.params.id)]);
    res.json({data:serialize(row)});
  });
  route('get','/shops/:id/building3d','Building model and facade asset keys',async (req,res) => {
    const shopId=uuid(req.params.id); await model.visible('shop',shopId);
    res.json({data:serialize(await model.required('SELECT id,building_model_key,cover_image_key FROM walkin.shops WHERE id=$1',[shopId]))});
  });
  route('get','/shops/:id/images','Shop capture asset metadata',async (req,res) => {
    const shopId=uuid(req.params.id),page=pagination(req.query); await model.visible('shop',shopId);
    pageResponse(res,await model.run('SELECT id,shop_id,front_image_key,front_image_versions_json,other_images_json FROM walkin.shop_images WHERE shop_id=$1 ORDER BY id LIMIT $2 OFFSET $3',[shopId,page.limit+1,page.offset]),page);
  },{parameters:pageParameters});
  const products = async (req,res) => {
    const page=pagination(req.query),args=[],where=[visibleProduct];
    if (req.params.id) { const shopId=uuid(req.params.id); await model.visible('shop',shopId); args.push(shopId);where.push(`p.shop_id=$${args.length}`); }
    if (req.query.categoryId) {args.push(uuid(req.query.categoryId));where.push(`p.category_id=$${args.length}`);}
    args.push('%'+queryText(req.query.q).replace(/[!%_]/g,'!$&')+'%');where.push(`p.name ILIKE $${args.length} ESCAPE '!'`);
    args.push(page.limit+1,page.offset);
    pageResponse(res,await model.run(`SELECT p.id,p.shop_id,p.name,p.quantity_available,p.price_minor,p.sale_price_minor,p.discount_minor,p.currency,p.category_id,p.subtitle,p.image_key,p.badges_json,p.is_active FROM walkin.shop_products p WHERE ${where.join(' AND ')} ORDER BY p.id LIMIT $${args.length-1} OFFSET $${args.length}`,args),page);
  };
  route('get','/products','Browse active products',products,{parameters:shopParams});
  route('get','/shops/:id/products','Products in a published shop',products,{parameters:shopParams});
  route('get','/products/:id','Active product details',async(req,res)=>res.json({data:serialize(await model.visible('product',uuid(req.params.id)))}));
  route('get','/search','Search published markets, shops and products by name',async(req,res)=>{
    const page=pagination(req.query),q=queryText(req.query.q);
    if(!q) reject(400,'invalid_query','q is required.');
    const rows=await model.run(`SELECT * FROM (
      SELECT 'market' AS kind,m.id,m.name FROM walkin.markets m WHERE m.status='published' AND m.name ILIKE $1 ESCAPE '!'
      UNION ALL SELECT 'shop',s.id,s.name FROM walkin.shops s WHERE ${visibleShop} AND s.name ILIKE $1 ESCAPE '!'
      UNION ALL SELECT 'product',p.id,p.name FROM walkin.shop_products p WHERE ${visibleProduct} AND p.name ILIKE $1 ESCAPE '!'
      ) found ORDER BY kind,id LIMIT $2 OFFSET $3`,['%'+q.replace(/[!%_]/g,'!$&')+'%',page.limit+1,page.offset]);
    pageResponse(res,rows,page);
  },{parameters:[...pageParameters,queryParameter('q')]});
}

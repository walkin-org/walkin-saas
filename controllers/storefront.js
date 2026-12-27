import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { decodeCursor, listOptions, storefrontFields } from '../models/catalog.js';
import { photoSizes, resizePhoto, storefrontPhotos } from '../config/photos.js';

// The upload is fully decoded and re-encoded: only a real JPEG or PNG is stored, and the
// stored copy carries no EXIF data (GPS position, device details) or trailing payload.
async function readPhoto(photo) {
  if (photo === '' || photo === undefined) return {bytes:null,mime:null};
  if (typeof photo !== 'string') return {error:'Invalid photo.',status:400};
  const bytes = Buffer.from(photo,'base64');
  if (bytes.length > 5*1024*1024) return {error:'Choose a photo under 5 MiB.',status:413};
  let mime;
  if (bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) mime='image/png';
  if (bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))) mime='image/jpeg';
  if (!mime || bytes.toString('base64') !== photo) return {error:'Choose a JPEG or PNG photo.',status:400};
  try {
    const image = sharp(bytes, { limitInputPixels: 40000000, failOn: 'truncated' });
    const { format } = await image.metadata();
    if (format !== mime.slice(6)) return {error:'Choose a JPEG or PNG photo.',status:400};
    const upright = image.rotate();
    const clean = await (format === 'png' ? upright.png() : upright.jpeg({ quality: 90 })).toBuffer();
    if (clean.length > 5*1024*1024) return {error:'Choose a photo under 5 MiB.',status:413};
    return {bytes:clean,mime};
  } catch {
    return {error:'Choose a valid JPEG or PNG photo.',status:400};
  }
}

// With STOREFRONT_PHOTO_BUCKET set, photo bytes go to the private S3 bucket and the row keeps
// only the object key. Without it (local development, tests) they stay in the database.
// Photos are always served through the authenticated API; the bucket is never public.
export function storefrontController(catalog, photos = storefrontPhotos()) {
  const discard = key => photos.remove(key).catch(error => console.error('Photo cleanup failed for ' + key + ': ' + error.message));
  return {
    detail: (req,res) => res.json(req.storefront),
    async list(req,res) {
      const {q = '',filter = 'all',sort = 'newest',limit = '24',cursor,road} = req.query;
      const owner = req.user.role === 'collector' ? req.user.id : null;
      if (typeof q !== 'string' || q.length > 300) return res.status(400).json({error:'Search must be up to 300 characters.'});
      if (road !== undefined) {
        if (typeof road !== 'string') return res.status(400).json({error:'Choose one road.'});
        return res.json({items:await catalog.onRoad(road,owner)});
      }
      const after = cursor === undefined ? null : decodeCursor(cursor);
      if (!listOptions.filters.includes(filter) || !listOptions.sorts.includes(sort) || (cursor !== undefined && !after) ||
          typeof limit !== 'string' || !/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100) {
        return res.status(400).json({error:'Use a listed filter and sort, a limit of 1–100 and the cursor from the previous page.'});
      }
      const page = catalog.page({owner,query:q.trim(),filter,sort,limit:Number(limit),after});
      // The totals on the filter tabs only change with the first page.
      const [result,counts] = await Promise.all([page,after ? null : catalog.counts(owner)]);
      res.json(counts ? {...result,counts} : result);
    },
    async photo(req,res) {
      const {size} = req.query;
      if (size !== undefined && !(typeof size === 'string' && Object.hasOwn(photoSizes,size))) return res.status(400).json({error:'Use size=small or size=medium, or leave it out for the original.'});
      const {id} = req.params;
      const photo = await catalog.photo(id);
      if (!photo) return res.status(404).json({error:'No photo.'});
      // The browser may keep a photo but asks again before each use, so an archived or deleted
      // photo, or an ended session, takes effect at once. An unchanged photo is not sent again.
      res.set('Cache-Control','private, no-cache');
      const key = photo.photo_key;
      if (!key) {
        const bytes = Buffer.from(photo.photo_bytes);
        return size ? res.type('image/webp').send(await resizePhoto(bytes,size)) : res.type(photo.mime).send(bytes);
      }
      if (!photos) return res.status(503).json({error:'Photo storage is not configured.'});
      // A stored photo never changes: a replacement gets a new key.
      const tag = '"'+key.slice(12)+'-'+(size ?? 'original')+'"';
      const send = (mime,bytes) => res.set('ETag',tag).type(mime).send(bytes);
      if (req.get('If-None-Match') === tag) return res.set('ETag',tag).status(304).end();
      if (!size) return send(photo.mime,await photos.get(key));
      const stillUsed = async () => (await catalog.run('SELECT photo_key FROM storefronts WHERE id=$1',[id]))[0]?.photo_key === key;
      send('image/webp',await photos.copy(key,size,stillUsed));
    },
    async update(req,res) {
      const {name,market,landmark} = req.details;
      const photo = await readPhoto(req.body.photo);
      if (photo.error) return res.status(photo.status).json({error:photo.error});
      // A replacement photo is uploaded first; the row then switches to it in one statement.
      const key = photos && photo.bytes ? await photos.put(photo.bytes,photo.mime) : null;
      const previous = key ? (await catalog.run('SELECT photo_key FROM storefronts WHERE id=$1',[req.params.id]))[0]?.photo_key : null;
      let sql = key
        ? 'UPDATE storefronts SET name=$1,market=$2,landmark=$3,mime=$4,photo_key=$5,photo_bytes=NULL'
        : 'UPDATE storefronts SET name=$1,market=$2,landmark=$3,mime=COALESCE($4,mime),photo_bytes=COALESCE($5,photo_bytes),photo_key=CASE WHEN $5::bytea IS NULL THEN photo_key ELSE NULL END';
      const args = [name,market,landmark,photo.mime,key || photo.bytes];
      if ('road_id' in req.details) {
        sql += ',road_id=$6,road_side=$7,offset_m=$8,frontage_m=$9';
        args.push(req.details.road_id,req.details.road_side,req.details.offset_m,req.details.frontage_m);
      }
      args.push(req.params.id);
      let rows;
      try {
        rows = await catalog.run(sql+' WHERE id=$'+args.length+' AND archived=0 RETURNING '+storefrontFields,args);
      } catch (error) {
        if (key) await discard(key);
        throw error;
      }
      if (!rows.length) {
        if (key) await discard(key);
        return res.status(404).json({error:'Storefront not found.'});
      }
      if (previous) await discard(previous);
      res.json(rows[0]);
    },
    async archive(req,res) {
      await catalog.run('UPDATE storefronts SET archived=1 WHERE id=$1',[req.params.id]);
      res.sendStatus(204);
    },
    // Administrators only (mounted under /admin, so it is also written to the audit log).
    // Unlike archive, this removes the record and its stored photo for good.
    async remove(req,res) {
      const id = req.params.storefront;
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return res.status(404).json({error:'Storefront not found.'});
      const rows = await catalog.run('DELETE FROM storefronts WHERE id=$1 RETURNING photo_key',[id]);
      if (!rows.length) return res.status(404).json({error:'Storefront not found.'});
      // The row is gone first, so a failed object delete can never leave a broken record.
      if (rows[0].photo_key && photos) await discard(rows[0].photo_key);
      res.sendStatus(204);
    },
    async create(req,res) {
      if (req.user.role === 'collector') {
        // Each collector has a daily capture ceiling, wherever the photo bytes are stored.
        const [{recent}] = await catalog.run('SELECT count(*)::integer AS recent FROM storefronts WHERE owner_user_id=$1 AND created>$2',[req.user.id,new Date(Date.now()-86400000).toISOString()]);
        if (recent >= 500) return res.status(429).json({error:'Daily capture limit reached. Try again tomorrow.'});
      }
      const photo = await readPhoto(req.body.photo);
      if (photo.error) return res.status(photo.status).json({error:photo.error});
      const id = randomUUID();
      const row = { id, ...req.details, created: new Date().toISOString(), mime:photo.mime || '', owner:req.user.email, owner_user_id:req.user.id };
      const key = photos && photo.bytes ? await photos.put(photo.bytes,photo.mime) : null;
      try {
        await catalog.add(row,key ? null : photo.bytes,key);
      } catch (error) {
        // Do not leave an object behind that no row points to.
        if (key) await discard(key);
        throw error;
      }
      res.status(201).json(row);
    }
  };
}

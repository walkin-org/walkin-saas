import { createHash } from 'node:crypto';
import { reject, serialize, snake } from './validation.js';
import { column, dbValue } from './resources.js';

export const digest = token => createHash('sha256').update(token).digest('hex');
// A published shop may be standalone, but must not expose a draft/archived parent market.
export const visibleShop = `s.status='published' AND (s.road_id IS NULL OR EXISTS (
  SELECT 1 FROM walkin.roads vr LEFT JOIN walkin.markets vm ON vm.id=vr.market_id
  WHERE vr.id=s.road_id AND (vm.id IS NULL OR vm.status='published')))`;
export const visibleProduct = `p.is_active AND EXISTS (SELECT 1 FROM walkin.shops s WHERE s.id=p.shop_id AND ${visibleShop})`;
export function platformModel(db) {
  const one = async (sql, args = [], run = db.run) => (await run(sql, args))[0];
  const required = async (sql, args = [], run = db.run) => {
    const row = await one(sql, args, run);
    if (!row) reject(404, 'not_found', 'Record not found.');
    return row;
  };
  return {
    ...db, one, required,
    async identity(req, _res, next) {
      // Existing authenticated email is the identity authority for this installation.
      const role = { admin: 'super_admin', collector: 'volunteer', consumer: 'user' }[req.user.role];
      // The platform profile is keyed by the signed-in account's own ID. A profile that already
      // exists under the same email but a different ID is never adopted: owning a password for
      // an address is not proof of owning the records stored against it.
      let user = await one(`SELECT u.id,u.email,u.display_name,r.tag FROM walkin.users u JOIN walkin.roles r ON r.id=u.role_id WHERE u.id=$1`, [req.user.id]);
      if (!user || user.tag !== role) {
        try {
          user = await one(`INSERT INTO walkin.users (email,display_name,role_id,id)
            VALUES ($1,$2,(SELECT id FROM walkin.roles WHERE tag=$3),$4)
            ON CONFLICT (id) DO UPDATE SET role_id=excluded.role_id
            RETURNING id,email,display_name`, [req.user.email, req.user.display_name || req.user.email.split('@')[0], role, req.user.id]);
        } catch (error) {
          if (error.code === '23505') reject(409, 'identity_conflict', 'This email is already linked to another profile. Ask an administrator to link the accounts.');
          throw error;
        }
      }
      req.platformUser = { id: user.id, email: user.email, display_name: user.display_name };
      next();
    },
    async write(resource, values, recordId, run = db.run) {
      const keys = Object.keys(values);
      if (!keys.length) reject(422, 'empty_patch', 'Supply at least one field.');
      const columns = keys.map(key => column(resource, key));
      const args = keys.map(key => dbValue(resource, key, values[key]));
      const params = keys.map((_, index) => '$' + (index + 1));
      let sql;
      if (recordId) {
        args.push(recordId);
        sql = `UPDATE walkin.${resource.table} SET ${columns.map((key, i) => key + '=' + params[i]).join(',')} WHERE id=$${args.length} RETURNING *`;
      } else sql = `INSERT INTO walkin.${resource.table} (${columns.join(',')}) VALUES (${params.join(',')}) RETURNING *`;
      return serialize(await required(sql, args, run));
    },
    async visible(kind, recordId, run = db.run) {
      const sql = {
        market: "SELECT id FROM walkin.markets WHERE id=$1 AND status='published'",
        shop: `SELECT s.id FROM walkin.shops s WHERE s.id=$1 AND ${visibleShop}`,
        product: `SELECT p.id,p.shop_id,p.name,p.quantity_available,p.price_minor,p.sale_price_minor,p.discount_minor,p.currency,p.category_id,p.subtitle,p.image_key,p.badges_json,p.is_active FROM walkin.shop_products p WHERE p.id=$1 AND ${visibleProduct}`,
      }[kind];
      return required(sql, [recordId], run);
    },
    async ownedCollection(userId, collectionId, run = db.run, lock = false) {
      return required('SELECT * FROM walkin.collections WHERE id=$1 AND user_id=$2' + (lock ? ' FOR UPDATE' : ''), [collectionId, userId], run);
    },
    async upsertProfile(userId, values, run) {
      const fields = Object.keys(values);
      if (!fields.length) return;
      const cols = fields.map(key => key === 'privacy' ? 'privacy_json' : snake(key));
      await run(`INSERT INTO walkin.user_profiles (user_id,${cols.join(',')}) VALUES ($1,${fields.map((_,i) => '$'+(i+2)).join(',')})
        ON CONFLICT (user_id) DO UPDATE SET ${cols.map(col => col+'=excluded.'+col).join(',')}`,
      [userId, ...fields.map(key => key === 'privacy' ? JSON.stringify(values[key]) : values[key])]);
    },
  };
}

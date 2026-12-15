import {stripRoutes} from './strip/routes.js';
import express from 'express';
import { platformModel } from './model.js';
import { adminRoutes } from './admin.js';
import { discoveryRoutes } from './discovery.js';
import { shoppingRoutes, sharedCollectionRoute } from './shopping.js';
import { profileRoutes } from './profile.js';
import { collectorRoutes } from './collector.js';
import { requireAdmin, requirePermanentPassword } from '../middlewares/access.js';
import { platformErrors, reject } from './validation.js';

export function platformRoutes(db,access,perUser=(_req,_res,next)=>next()) {
  const router=express.Router(),model=platformModel(db);
  // Bodies are parsed only after the caller is authenticated.
  const json=express.json({limit:'128kb'});
  // A malformed APP_URL fails at startup instead of on every request.
  const configured=process.env.APP_URL ? new URL(process.env.APP_URL).origin : null;
  // Same-origin enforcement for browser mutations; native clients do not send Origin.
  router.use((req,_res,next)=>{
    if(!['GET','HEAD','OPTIONS'].includes(req.method) && req.get('Origin')) {
      const expected=configured || `${req.protocol}://${req.get('host')}`;
      if(req.get('Origin')!==expected) reject(403,'invalid_origin','Use the same origin as the API.');
    }
    next();
  });
  if(!db.stripDisabled)stripRoutes(router,model,access,perUser,json);
  sharedCollectionRoute(router,model);
  router.use('/admin',access.authenticate,requirePermanentPassword,requireAdmin,perUser,json,access.auditMutations,adminRoutes(model));
  router.use('/collector',access.authenticate,requirePermanentPassword,(req,_res,next)=>{
    if(req.user.role!=='collector') reject(403,'collector_required','Collector access required.');next();
  },perUser,json,model.identity,collectorRoutes(model));
  router.use(access.authenticateMobile,perUser,json,model.identity);
  discoveryRoutes(router,model);
  shoppingRoutes(router,model);
  profileRoutes(router,model);
  router.use((_req,_res)=>reject(404,'not_found','API route not found.'));
  router.use(platformErrors);
  return router;
}

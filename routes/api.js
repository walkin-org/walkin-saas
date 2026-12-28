import express from 'express';
import { accessController } from '../controllers/access.js';
import { healthController } from '../controllers/health.js';
import { databaseController } from '../controllers/schema.js';
import { storefrontController } from '../controllers/storefront.js';
import { requireAdmin, requirePermanentPassword } from '../middlewares/access.js';
import { jsonRequests } from '../middlewares/http.js';
import { clientKey, rateLimit } from '../middlewares/limits.js';
import { loadStorefront, validateDetails } from '../middlewares/storefront.js';
import { mobileCatalog } from '../controllers/mobile.js';
import { marketRoads } from '../controllers/roads.js';
import { platformRoutes } from '../platform/routes.js';
import { documentationRoutes } from '../platform/documentation.js';

export async function apiRoutes(catalog, report) {
  const router = express.Router();
  const access = await accessController(catalog);
  const health = healthController(catalog, report);
  const storefront = storefrontController(catalog);
  const json = express.json({ limit: '4kb' });
  const perMinute = Number(process.env.RATE_LIMIT_PER_MINUTE) || 600;
  // One ceiling per client network before any work is done, and one per signed-in account.
  const perUser = rateLimit({ limit: Math.ceil(perMinute / 2), key: req => req.user?.id });
  const staff = [access.authenticate, perUser];

  router.use(rateLimit({ limit: perMinute, key: clientKey }));
  router.get('/health', health.ready);

  // API reference: administrators only by default. API_DOCS=public opens it (local development),
  // API_DOCS=off removes it.
  const docs = process.env.API_DOCS || 'admin';
  if (!['admin','public','off'].includes(docs)) throw new Error('API_DOCS must be admin, public or off.');
  if (docs === 'admin') router.use(['/openapi.json','/docs'], access.authenticate, requirePermanentPassword, requireAdmin);
  if (docs !== 'off') router.use(documentationRoutes());

  // Email confirmation is a plain HTML form so it works straight from a mail client.
  router.get('/verify-email', access.verifyPage);
  router.post('/verify-email', express.urlencoded({ extended: false, limit: '1kb' }), access.verifyConfirm);

  router.use(jsonRequests);
  router.use('/v1',platformRoutes(catalog,access,perUser));
  const mobile = express.Router();
  const feed = mobileCatalog(catalog);
  const roads = marketRoads(catalog);
  mobile.post('/register',json,access.registerConsumer);
  mobile.post('/verification',json,access.resendVerification);
  mobile.post('/login',json,access.mobileLogin);
  mobile.use(access.authenticateMobile,perUser);
  mobile.get('/me',access.me);
  mobile.post('/password',json,access.mobilePassword);
  mobile.post('/logout',access.mobileLogout);
  // Strict pilot deployments must not serve the older, unreviewed feed alongside a strip.
  if (process.env.STRIP_ONLY === 'true' || ['members','public'].includes(process.env.STRIP_ACCESS)) {
    const retired = (_req,res) => res.status(410).json({error:'Use the reviewed road strip.'});
    mobile.use('/storefronts',retired);
    mobile.get('/roads/:roadId/map',retired);
  }
  mobile.get('/storefronts',feed.list);
  mobile.get('/storefronts/:id',feed.detail);
  mobile.get('/storefronts/:id/photo',storefront.photo);
  mobile.get('/roads',roads.list);
  mobile.get('/roads/:roadId/map',roads.map);
  mobile.use((_req,res) => res.status(404).json({error:'Mobile route not found.'}));
  router.use('/mobile',mobile);
  router.post('/login', json, access.login);
  router.post('/password-reset', json, access.resetRequest);
  router.post('/password-reset/confirm', json, access.resetConfirm);
  router.use(staff);
  router.get('/me', access.me);
  router.post('/logout', access.logout);
  router.post('/password', json, access.password);
  router.use(requirePermanentPassword);
  router.get('/roads',roads.list);
  router.post('/roads',json,roads.create);

  router.use('/admin', requireAdmin, access.auditMutations);
  router.get('/admin/overview', health.overview);
  router.get('/admin/logs', health.logs);
  router.get('/admin/audit', access.auditLog);
  router.get('/admin/database', databaseController(catalog).map);
  router.get('/admin/collectors', access.listCollectors);
  router.post('/admin/collectors', json, access.invite);
  router.patch('/admin/collectors/:email', json, access.updateCollector);
  router.delete('/admin/collectors/:email', access.removeCollector);
  router.post('/admin/collectors/:email/invitation', json, access.resendInvitation);
  router.delete('/admin/storefronts/:storefront', storefront.remove);

  router.param('id', loadStorefront(catalog));
  router.get('/storefronts', storefront.list);
  router.post('/storefronts', express.json({ limit: '7mb' }), validateDetails, roads.placement, storefront.create);
  router.get('/storefronts/:id', storefront.detail);
  router.get('/storefronts/:id/photo', storefront.photo);
  router.put('/storefronts/:id', express.json({limit:'7mb'}), validateDetails, roads.placement, storefront.update);
  router.delete('/storefronts/:id', storefront.archive);
  router.use((_req,res) => res.status(404).json({error:'API route not found.'}));
  return router;
}

import {stripCache} from './platform/strip/cache.js';
import {startWorker} from './platform/strip/worker.js';
import {captureStore} from './platform/strip/storage.js';
import {stripMemory} from './platform/strip/memory.js';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { openCatalog } from './models/catalog.js';
import { monitor } from './middlewares/monitor.js';
import { securityHeaders, handleError } from './middlewares/http.js';
import { apiRoutes } from './routes/api.js';
import { buildClient } from './client-build.js';
import { registerPages } from './routes/page-loading.js';
import { existsSync } from 'node:fs';

const env = process.env;
const production = env.NODE_ENV === 'production';
if (env.APP_URL) {
  let url;
  try { url = new URL(env.APP_URL); } catch { throw new Error('APP_URL must be an absolute URL such as https://studio.example.com.'); }
  if (!['http:','https:'].includes(url.protocol)) throw new Error('APP_URL must use http or https.');
}
if (production && !env.APP_URL?.startsWith('https://')) throw new Error('NODE_ENV=production requires APP_URL to be the public https:// origin, so session cookies are Secure and HSTS is sent.');
// TRUST_PROXY is the number of reverse proxies in front of the app, or a list of their addresses.
// Without it every client behind a proxy shares one address and one rate limit.
function trustProxy(value = '') {
  const setting = value.trim();
  if (!setting) return false;
  if (setting === 'true') throw new Error('TRUST_PROXY=true trusts any X-Forwarded-For header. Use the number of proxies (for example 1) or their addresses.');
  return /^\d+$/.test(setting) ? Number(setting) : setting.split(',').map(part => part.trim());
}
const proxies = trustProxy(env.TRUST_PROXY);
const catalog = await openCatalog();
// Unconfigured legacy deployments should never write surveys to ephemeral container storage.
catalog.stripDisabled = env.DATABASE_MODE !== 'local' && !env.STRIP_WORKER;
if (!catalog.stripDisabled) {
  catalog.captureStore = captureStore();
  catalog.stripCache = stripCache(catalog.captureStore);
  catalog.stripMemory = stripMemory();
  if (env.STRIP_WORKER !== 'external') startWorker(catalog, catalog.captureStore);
}
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', proxies);
if (!proxies) {
  let warned = false;
  app.use((req,_res,next) => {
    if (!warned && req.headers['x-forwarded-for']) {
      warned = true;
      console.warn('Requests are arriving through a proxy but TRUST_PROXY is not set. Set TRUST_PROXY (for example 1) so rate limits apply per client instead of to everyone at once.');
    }
    next();
  });
}
app.use(securityHeaders);
const report = monitor(app);
const api = await apiRoutes(catalog, report);
app.use('/api', api);
// Production serves the bundle built by "npm run build"; it is only compiled at start when missing.
if (!production || !existsSync(new URL('./public/dist/app.js', import.meta.url))) await buildClient(process.execArgv.includes('--watch'));
await registerPages(app);
app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));
app.use(handleError);
const host = env.HOST || '127.0.0.1';
if (!['127.0.0.1','localhost','::1'].includes(host) && !env.APP_URL?.startsWith('https://')) {
  console.warn('Listening on '+host+' without an https:// APP_URL: sign-in cookies and passwords travel unencrypted. Use this only on a trusted development network.');
}
const server = app.listen(Number(env.PORT || 3000), host, () => {
  console.log('Walkin Studio listening at http://' + host + ':' + server.address().port);
});

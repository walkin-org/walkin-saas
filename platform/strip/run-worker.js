import {stripCache} from './cache.js';
import {connectDatabase} from '../../config/database.js';
import {captureStore} from './storage.js';
import {startWorker} from './worker.js';

if (process.env.DATABASE_MODE === 'local' || process.env.STRIP_WORKER !== 'external' ||
    !process.env.CAPTURE_BUCKET || !process.env.AWS_REGION) {
  throw Error('External worker requires PostgreSQL, STRIP_WORKER=external, CAPTURE_BUCKET and AWS_REGION.');
}
const store = captureStore();
const db = await connectDatabase();
try {
  await db.run('SELECT 1 FROM walkin.capture_jobs LIMIT 1');
  db.stripCache=stripCache(store,process.env,{workerOnly:true});
  const stop = startWorker(db, store);
  async function shutdown() {
    await stop();
    await db.pool.end();
  }
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
} catch (error) {
  await db.pool.end();
  throw error;
}

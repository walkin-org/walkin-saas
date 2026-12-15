// Explicitly select local storage even when .env contains a shared DATABASE_URL.
// Isolate the pilot from the everyday local catalog and any configured external services.
if (process.argv.includes('--pilot')) {
  Object.assign(process.env, {
    HOST: '127.0.0.1', PORT: '3100', APP_URL: 'http://127.0.0.1:3100',
    DATA_DIR: 'data/strip-pilot', LOCAL_DATABASE_DIR: 'data/strip-pilot/postgres',
    CAPTURE_DIRECTORY: 'data/strip-pilot/images', STRIP_ACCESS: 'admin', STRIP_ONLY: 'true'
  });
  for (const key of ['SMTP_HOST','CAPTURE_BUCKET','STOREFRONT_PHOTO_BUCKET','STRIP_QUEUE_URL']) delete process.env[key];
}
process.env.DATABASE_MODE = 'local';
process.env.DB_AUTO_MIGRATE = 'true';
process.env.STRIP_WORKER = 'inline';
await import('./server.js');

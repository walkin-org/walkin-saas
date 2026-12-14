// Explicitly select local storage even when .env contains a shared DATABASE_URL.
process.env.DATABASE_MODE = 'local';
process.env.DB_AUTO_MIGRATE = 'true';
await import('./server.js');

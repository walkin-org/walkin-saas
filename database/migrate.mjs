// Applies every schema change (the walkin schema and the legacy catalog tables) and exits.
// Run this with a database role that owns the schema; the server itself can then run with
// DB_AUTO_MIGRATE=false and a role limited to SELECT/INSERT/UPDATE/DELETE.
import { connectDatabase } from '../config/database.js';
import { migrateCatalog } from '../models/catalog.js';

try {
  const db = await connectDatabase();
  try {
    await migrateCatalog(db);
    console.log('Walkin database schema is up to date.');
  } finally {
    await db.pool.end();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

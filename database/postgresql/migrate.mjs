import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pendingMigrations, readMigrations } from '../migrations.mjs';

const migrationsUrl = new URL('./migrations/', import.meta.url);

export async function migratePostgres(client, directory = migrationsUrl) {
  const migrations = readMigrations(directory);
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL search_path TO pg_catalog");
    await client.query("SET LOCAL lock_timeout TO '10s'");
    await client.query("SET LOCAL statement_timeout TO '60s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('walkin.postgresql.migrations'))");
    await client.query('CREATE SCHEMA IF NOT EXISTS walkin');
    const { rows: [state] } = await client.query(`
      SELECT to_regclass('walkin._walkin_migrations') IS NOT NULL AS registered,
        EXISTS (
          SELECT 1 FROM pg_class
          WHERE relnamespace = 'walkin'::regnamespace
        ) OR EXISTS (
          SELECT 1 FROM pg_proc
          WHERE pronamespace = 'walkin'::regnamespace
        ) OR EXISTS (
          SELECT 1 FROM pg_type
          WHERE typnamespace = 'walkin'::regnamespace
        ) AS occupied
    `);
    if (state.occupied && !state.registered) {
      throw new Error('The walkin schema already contains objects without a migration ledger.');
    }

    await client.query(`CREATE TABLE IF NOT EXISTS walkin._walkin_migrations (
      id text PRIMARY KEY,
      sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
      applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    const { rows: applied } = await client.query('SELECT id, sha256 FROM walkin._walkin_migrations ORDER BY id COLLATE "C"');
    const pending = pendingMigrations(migrations, applied);
    for (const migration of pending) {
      await client.query(migration.sql);
      await client.query('INSERT INTO walkin._walkin_migrations (id, sha256) VALUES ($1, $2)', [migration.id, migration.sha256]);
    }

    await client.query('COMMIT');
    return pending.map(migration => migration.id);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 2 || !process.env.DATABASE_URL) {
      throw new Error('Set DATABASE_URL to your PostgreSQL writer endpoint, then run npm run db:migrate.');
    }
    const { Client } = (await import('pg')).default;
    const { databaseOptions } = await import('../../config/database.js');
    const client = new Client(databaseOptions());
    try {
      await client.connect();
      const applied = await migratePostgres(client);
      console.log(applied.length ? `Applied ${applied.join(', ')}.` : 'Walkin PostgreSQL schema is up to date.');
    } finally {
      await client.end();
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}


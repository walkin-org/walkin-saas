import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const hasTestServer = Boolean(process.env.WALKIN_TEST_DATABASE_URL);
export const hasTestEngine = true;

export async function openTestServer(t) {
  const url = new URL(process.env.WALKIN_TEST_DATABASE_URL);
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!isLocal || url.searchParams.has('host') || url.searchParams.has('hostaddr')) {
    throw new Error('WALKIN_TEST_DATABASE_URL must point to a disposable local PostgreSQL server.');
  }

  const { Client } = (await import('pg')).default;
  const admin = new Client({ connectionString: url.href });
  const name = `walkin_test_${randomBytes(8).toString('hex')}`;
  let created = false;
  let client;
  t.after(async () => {
    try {
      await client?.end();
      if (created) await admin.query(`DROP DATABASE "${name}"`);
    } finally {
      await admin.end();
    }
  });

  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  created = true;
  url.pathname = '/' + name;
  url.searchParams.delete('dbname');
  const connectionString = url.href;
  client = new Client({ connectionString });
  await client.connect();
  return { client, connectionString };
}

export async function openTestEngine(t) {
  if (hasTestServer) return (await openTestServer(t)).client;

  const module = process.env.WALKIN_TEST_PGLITE_MODULE ? pathToFileURL(resolve(process.env.WALKIN_TEST_PGLITE_MODULE)).href : '@electric-sql/pglite';
  const { PGlite } = await import(module);
  const db = new PGlite({ extensions: { pg_trgm } });
  t.after(() => db.close());
  return {
    query: async (sql, values) => values ? db.query(sql, values) : (await db.exec(sql)).at(-1),
  };
}


import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

export async function connectLocalDatabase() {
  const directory = resolve(process.env.LOCAL_DATABASE_DIR || 'data/local-postgres');
  await mkdir(directory, {recursive:true, mode:0o700});
  const engine = new PGlite(directory, { extensions: { pg_trgm } });
  await engine.waitReady;
  // Serialize complete transactions as well as individual queries: PGlite has one connection.
  let pending = Promise.resolve();
  const connect = async () => {
    const previous = pending;
    let unlock;
    pending = new Promise(resolve => { unlock = resolve; });
    await previous;
    return {
      query: (sql, values) => values ? engine.query(sql, values) : engine.exec(sql).then(results => results.at(-1)),
      release: unlock,
    };
  };
  const query = async (sql, values) => {
    const client = await connect();
    try { return await client.query(sql, values); } finally { client.release(); }
  };
  const run = async (sql, values = []) => (await query(sql, values)).rows;
  const transaction = async work => {
    const client = await connect();
    try {
      await client.query('BEGIN');
      const result = await work(async (sql, values = []) => (await client.query(sql, values)).rows);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  };
  console.log('Using embedded local database at ' + directory + ' (DATABASE_URL is ignored).');
  return {
    run,
    transaction,
    migrate: transaction,
    addColumn: (table, column, definition) => query('ALTER TABLE ' + table + ' ADD COLUMN IF NOT EXISTS ' + column + ' ' + definition),
    pool: { connect, query, end: async () => { await pending; await engine.close(); } },
  };
}

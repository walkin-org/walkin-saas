import pg from 'pg';

export async function connectDatabase() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to connect to PostgreSQL.');
  }
  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 10000 });
  const run = async (sql, values) => (await pool.query(sql, values)).rows;
  const addColumn = (table, column, definition) => pool.query('ALTER TABLE '+table+' ADD COLUMN IF NOT EXISTS '+column+' '+definition);
  const migrate = async work => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('walkin.users.schema'))");
      await work(async (sql, values = []) => (await client.query(sql, values)).rows);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  };
  return { run, addColumn, migrate };
}

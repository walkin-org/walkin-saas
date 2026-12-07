import pg from 'pg';

// Refuse to send credentials and data to a remote database over an unencrypted connection.
function requireEncryptedConnection(connectionString) {
  if (process.env.DATABASE_ALLOW_PLAINTEXT === 'true') return;
  let url;
  try { url = new URL(connectionString); } catch { return; }
  if (['', 'localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return;
  const mode = url.searchParams.get('sslmode');
  const ssl = url.searchParams.get('ssl');
  if (['require', 'verify-ca', 'verify-full'].includes(mode) || ssl === 'true' || ssl === '1') return;
  throw new Error('DATABASE_URL points at a remote host without TLS. Add sslmode=verify-full (recommended) or set DATABASE_ALLOW_PLAINTEXT=true for a trusted private network.');
}

export async function connectDatabase() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to connect to PostgreSQL.');
  }
  requireEncryptedConnection(connectionString);
  const pool = new pg.Pool({
    connectionString, connectionTimeoutMillis: 10000,
    // Bound slow queries so one expensive search cannot hold a pooled connection indefinitely.
    statement_timeout: 20000, query_timeout: 25000, idle_in_transaction_session_timeout: 30000,
  });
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
  const transaction = async work => {
    const client = await pool.connect();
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
  return { run, addColumn, migrate, transaction, pool };
}

import pg from 'pg';
import { Signer } from '@aws-sdk/rds-signer';
import { setTimeout as delay } from 'node:timers/promises';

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

export function databaseOptions({ DATABASE_URL: connectionString, DATABASE_IAM_AUTH } = process.env) {
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to connect to PostgreSQL. Use npm run dev:local to develop with an embedded local database.');
  }
  if (DATABASE_IAM_AUTH !== 'true') {
    requireEncryptedConnection(connectionString);
    return { connectionString, connectionTimeoutMillis: 10000 };
  }

  const url = new URL(connectionString);
  const region = url.hostname.match(/^[a-z0-9-]+\.[a-z0-9-]+\.([a-z0-9-]+)\.rds\.amazonaws\.com$/)?.[1];
  if (!region || !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.username || url.password || url.pathname.length < 2 || url.hash ||
      url.search !== '?sslmode=verify-full') {
    throw new Error('IAM requires postgresql://USER@RDS_ENDPOINT:5432/DB?sslmode=verify-full without a password or additional options.');
  }
  const host = url.hostname, port = Number(url.port || 5432), user = decodeURIComponent(url.username);
  const signer = new Signer({ region, hostname: host, port, username: user });
  // Resolve a fresh token for each physical connection, including after an Aurora auto-pause.
  return {
    host, port, user, database: decodeURIComponent(url.pathname.slice(1)),
    ssl: { rejectUnauthorized: true }, password: () => signer.getAuthToken(),
    connectionTimeoutMillis: 60000,
  };
}

export async function connectDatabase() {
  if (process.env.DATABASE_MODE === 'local') {
    if (process.env.NODE_ENV === 'production') throw new Error('Local database mode is for development only.');
    const { connectLocalDatabase } = await import('./local-database.js');
    return connectLocalDatabase();
  }
  const options = databaseOptions();
  const pool = new pg.Pool({
    ...options,
    // Bound slow queries so one expensive search cannot hold a pooled connection indefinitely.
    statement_timeout: 20000, query_timeout: 25000, idle_in_transaction_session_timeout: 30000,
  });
  // A dropped connection (Aurora restart, failover, network blip) is reported as an 'error'
  // event, which ends the process when nobody listens. The pool already discards the connection
  // and opens a new one; a query in progress still fails with its own error. The client listener
  // also covers connections that are checked out, which the pool itself does not watch.
  pool.on('error', error => console.warn('Database connection lost: ' + error.message));
  pool.on('connect', client => client.on('error', () => {}));
  // Aurora can reject the initial handshake while resuming. Retry only connection
  // acquisition, before sending any application or migration statements.
  if (typeof options.password === 'function') {
    for (let attempt = 1; ; attempt++) {
      try {
        const client = await pool.connect();
        client.release();
        break;
      } catch (error) {
        if (attempt >= 3 || !['08001', '57P03', 'EAI_AGAIN', 'ENOTFOUND'].includes(error.code)) {
          await pool.end();
          throw error;
        }
        await delay(3000 * attempt);
      }
    }
  }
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

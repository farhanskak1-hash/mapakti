import pg from 'pg';

const { Pool } = pg;

let pool;

export function getPool() {
  if (!pool) {
    const connectionUri = process.env.DATABASE_URL;
    if (!connectionUri) {
      throw new Error('Environment variable DATABASE_URL belum diatur.');
    }

    const sslConfig = process.env.DB_SSL_CA
      ? {
          ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n'),
          rejectUnauthorized: true
        }
      : {
          rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true'
        };

    pool = new Pool({
      connectionString: connectionUri,
      ssl: sslConfig,
      max: 5,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 15000
    });
  }
  return pool;
}

export async function withTransaction(dbPool, fn) {
  const client = await dbPool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[DB Rollback Error]', rollbackErr.message);
    }
    throw err;
  } finally {
    client.release();
  }
}

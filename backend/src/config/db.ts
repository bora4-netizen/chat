import mysql from 'mysql2/promise';
import { env, getSanitizedDbConfig } from './env.js';

export const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  connectionLimit: 10,
  namedPlaceholders: true,
  timezone: 'Z',
  // Needed for some MySQL 8 deployments using caching_sha2_password over TCP.
  allowPublicKeyRetrieval: true,
  connectTimeout: 15000,
  waitForConnections: true,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  ...(env.db.ssl ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } as any } : {}),
});

export async function pingDb() {
  const conn = await pool.getConnection();
  try {
    await conn.ping();
  } finally {
    conn.release();
  }
}

export async function checkDbConnection(): Promise<{ ok: boolean; error?: string; config: ReturnType<typeof getSanitizedDbConfig> }> {
  const config = getSanitizedDbConfig();
  try {
    await pingDb();
    return { ok: true, config };
  } catch (err: any) {
    const code = err?.code ? String(err.code) : 'DB_ERROR';
    const message = err?.message ? String(err.message) : 'Unknown database error';
    return { ok: false, error: `${code}: ${message}`, config };
  }
}

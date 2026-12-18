import mysql from 'mysql2/promise';

export type RetryDbConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
  database?: string;
  ssl: boolean;
};

const RETRYABLE_CODES = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EAI_AGAIN', // temporary DNS failure
  'PROTOCOL_CONNECTION_LOST',
  'ECONNRESET',
]);

export function isRetryableDbError(err: any): boolean {
  const code = String(err?.code || '');
  if (RETRYABLE_CODES.has(code)) return true;
  const msg = String(err?.message || '');
  // Some DNS errors surface without code in message
  return /getaddrinfo EAI_AGAIN|Temporary failure in name resolution/i.test(msg);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitForDatabase(cfg: RetryDbConfig, opts: { timeoutMs?: number; silent?: boolean } = {}) {
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const started = Date.now();
  let attempt = 0;
  let lastErr: any;

  while (Date.now() - started < timeoutMs) {
    attempt++;
    try {
      const conn = await mysql.createConnection({
        host: cfg.host,
        port: cfg.port,
        user: cfg.user,
        password: cfg.password,
        // Do not require database to exist yet (migration may create it).
        connectTimeout: 10_000,
        allowPublicKeyRetrieval: true,
        ...(cfg.ssl ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } as any } : {}),
      });
      try {
        await conn.ping();
      } finally {
        await conn.end();
      }
      const elapsed = ((Date.now() - started) / 1000).toFixed(1);
      console.log(`[db] Database connection established (attempt ${attempt}, ${elapsed}s).`);
      return { attempts: attempt, elapsedMs: Date.now() - started };
    } catch (err: any) {
      lastErr = err;
      const code = String(err?.code || 'DB_ERROR');
      const elapsed = ((Date.now() - started) / 1000).toFixed(1);
      const remaining = timeoutMs - (Date.now() - started);
      const retryable = isRetryableDbError(err);
      if (!retryable || remaining <= 0) {
        throw err;
      }
      // Exponential backoff: 1s, 2s, 4s, 5s cap
      const backoff = Math.min(1000 * Math.pow(2, Math.min(attempt - 1, 3)), 5000);
      const waitMs = Math.min(backoff, remaining);
      console.warn(`[db] MySQL not ready (attempt ${attempt}, ${elapsed}s, code=${code}). Retrying in ${(waitMs / 1000).toFixed(1)}s...`);
      await sleep(waitMs);
    }
  }

  throw lastErr || new Error('Database connection timed out');
}

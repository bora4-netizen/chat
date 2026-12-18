import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';
import http from 'http';
import rateLimit from 'express-rate-limit';
import { env, getSanitizedDbConfig, getAllowedOrigins } from './config/env.js';
import { pingDb } from './config/db.js';
import { runMigrations } from './migrate.js';
import { waitForDatabase } from './utils/dbRetry.js';
import { authRouter } from './routes/auth.js';
import { usersRouter } from './routes/users.js';
import { friendsRouter } from './routes/friends.js';
import { conversationsRouter } from './routes/conversations.js';
import { miscRouter } from './routes/misc.js';
import { p2pRouter } from './routes/p2p.js';
import { errorHandler, notFound } from './middleware/error.js';
import { initSocket } from './socket/index.js';

async function main() {
  const dbCfg = getSanitizedDbConfig();
  console.log(`[startup] DB target ${dbCfg.host}:${dbCfg.port} db=${dbCfg.database} user=${dbCfg.user} passwordSet=${dbCfg.passwordSet}`);

  // Wait for MySQL to become reachable (handles startup race where DB starts after backend).
  console.log(`[startup] Waiting for MySQL connection (max 60s)...`);
  try {
    await waitForDatabase({
      host: env.db.host,
      port: env.db.port,
      user: env.db.user,
      password: env.db.password,
      ssl: env.db.ssl,
    }, { timeoutMs: 60_000 });
  } catch (err: any) {
    const code = err?.code ? String(err.code) : 'DB_ERROR';
    const target = `${dbCfg.host}:${dbCfg.port} db=${dbCfg.database} user=${dbCfg.user} ssl=${dbCfg.ssl}`;
    throw new Error(`[startup] MySQL did not become ready within 60s (${code}) at ${target}. ${err?.message || err}`);
  }

  const autoMigrate = (process.env.AUTO_MIGRATE ?? 'true').toLowerCase() !== 'false';
  if (autoMigrate) {
    console.log('[startup] Running database migrations...');
    await runMigrations();
    console.log('[startup] Database migrations completed.');
  } else {
    console.log('[startup] AUTO_MIGRATE=false, skipping migrations.');
  }

  try {
    await pingDb();
    console.log('[startup] Database connection verified.');
  } catch (err: any) {
    const code = err?.code ? String(err.code) : 'DB_ERROR';
    const target = `${dbCfg.host}:${dbCfg.port} db=${dbCfg.database} user=${dbCfg.user} ssl=${dbCfg.ssl}`;
    const hints: Record<string, string> = {
      ECONNREFUSED: 'MySQL refused the TCP connection. Verify DB_HOST/DB_PORT and that MySQL is listening on that interface/port.',
      ETIMEDOUT: 'Connection timed out. Check network/firewall/security-group rules and DB host/port reachability.',
      ENOTFOUND: 'Database host could not be resolved. Verify DB_HOST.',
      ER_ACCESS_DENIED_ERROR: 'MySQL authentication failed. Verify DB_USER/DB_PASSWORD.',
      ER_BAD_DB_ERROR: 'Database name was not found. Verify DB_NAME.',
    };
    const hint = hints[code] ? ` ${hints[code]}` : '';
    throw new Error(`[startup] Database connection failed (${code}) at ${target}.${hint} Original: ${err?.message || err}`);
  }

  // Server-side cleanup for disappearing/expired messages
  const cleanupExpiredMessages = async () => {
    try {
      const [res]: any = await (await import('./config/db.js')).pool.execute(
        `DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at <= NOW()`
      );
      if (res?.affectedRows) console.log(`[cleanup] Deleted ${res.affectedRows} expired messages`);
    } catch (err: any) {
      // ignore when column/table not ready
      if (err?.code !== 'ER_BAD_FIELD_ERROR') console.error('[cleanup] expired messages failed', err?.message || err);
    }
  };
  setInterval(cleanupExpiredMessages, 60 * 1000);
  cleanupExpiredMessages().catch(() => {});

  const app = express();
  const server = http.createServer(app);
  initSocket(server);

  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  const allowedOrigins = getAllowedOrigins();
  console.log(`[startup] CORS allowed origins: ${allowedOrigins.join(', ')}`);
  app.use(cors({
    origin(origin, callback) {
      // Allow non-browser requests (no Origin header) and allowed web origins.
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
  }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  const uploadsDir = path.resolve(process.cwd(), 'uploads');
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
  app.use('/uploads', express.static(uploadsDir));

  app.get('/api/health', (_req, res) => res.json({ ok: true, name: 'BORA Messenger API' }));

  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 100, standardHeaders: true, legacyHeaders: false });
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/register', authLimiter);
  app.use('/api/auth/forgot-password', authLimiter);

  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/friends', friendsRouter);
  app.use('/api/conversations', conversationsRouter);
  app.use('/api/p2p', p2pRouter);
  app.use('/api', miscRouter);

  app.use(notFound);
  app.use(errorHandler);

  server.listen(env.port, () => {
    console.log(`[startup] BORA Messenger API listening on http://localhost:${env.port} (env=${env.nodeEnv})`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[process] unhandledRejection', (reason as any)?.message || reason);
  console.error(reason);
});

process.on('uncaughtException', (err) => {
  console.error('[process] uncaughtException', (err as any)?.message || err);
  console.error(err);
});

main().catch((err) => {
  const code = (err as any)?.code ? ` code=${(err as any).code}` : '';
  console.error(`[startup] Failed to start server:${code}`, err?.message || err);
  console.error(err);
  process.exit(1);
});

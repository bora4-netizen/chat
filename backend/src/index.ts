import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';
import http from 'http';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { pingDb } from './config/db.js';
import { authRouter } from './routes/auth.js';
import { usersRouter } from './routes/users.js';
import { friendsRouter } from './routes/friends.js';
import { conversationsRouter } from './routes/conversations.js';
import { miscRouter } from './routes/misc.js';
import { errorHandler, notFound } from './middleware/error.js';
import { initSocket } from './socket/index.js';

async function main() {
  await pingDb();
  console.log('Database connected');

  const app = express();
  const server = http.createServer(app);
  initSocket(server);

  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: env.clientOrigin, credentials: true }));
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
  app.use('/api', miscRouter);

  app.use(notFound);
  app.use(errorHandler);

  server.listen(env.port, () => {
    console.log(`BORA Messenger API listening on http://localhost:${env.port}`);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

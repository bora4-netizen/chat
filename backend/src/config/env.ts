import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load backend/.env explicitly so startup does not depend on the process CWD.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optional(...names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name];
    if (value !== undefined && value !== '') return value;
  }
  return undefined;
}

function parseDatabaseUrl(urlStr: string | undefined) {
  if (!urlStr) return null;
  try {
    const u = new URL(urlStr);
    if (!u.protocol.startsWith('mysql')) return null;
    return {
      host: u.hostname || undefined,
      port: u.port ? Number(u.port) : undefined,
      user: u.username ? decodeURIComponent(u.username) : undefined,
      password: u.password ? decodeURIComponent(u.password) : undefined,
      database: u.pathname ? u.pathname.replace(/^\//, '') || undefined : undefined,
    };
  } catch {
    return null;
  }
}

const dbUrl = parseDatabaseUrl(optional('DATABASE_URL', 'MYSQL_URL', 'DB_URL'));

const dbHost = optional('DB_HOST', 'MYSQL_HOST', 'MYSQLHOST') || dbUrl?.host || 'localhost';
const dbPort = Number(optional('DB_PORT', 'MYSQL_PORT', 'MYSQLPORT') || dbUrl?.port || 3306);
const dbUser = optional('DB_USER', 'MYSQL_USER', 'MYSQLUSER') || dbUrl?.user || 'root';
// Password can legitimately be empty for local dev, but we still read common aliases.
const dbPassword =
  process.env.DB_PASSWORD ?? process.env.MYSQL_PASSWORD ?? process.env.MYSQL_ROOT_PASSWORD ?? process.env.DB_PASS ?? dbUrl?.password ?? '';
const dbName = optional('DB_NAME', 'MYSQL_DATABASE', 'MYSQLDATABASE') || dbUrl?.database || 'bora_messenger';

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  db: {
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    database: dbName,
    ssl: (process.env.DB_SSL || '').toLowerCase() === 'true',
  },
  jwtSecret: required('JWT_SECRET', 'dev_secret_change_me'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  appUrl: process.env.APP_URL || 'http://localhost:5173',
  apiUrl: process.env.API_URL || 'http://localhost:4000',
};


export function getAllowedOrigins(): string[] {
  const raw = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map(s => s.trim()).filter(Boolean);
  const defaults = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost', 'http://127.0.0.1'];
  const set = new Set<string>(raw);
  // Always include common local dev origins so local frontend dev works against a
  // production-configured backend without weakening deployed origin restrictions.
  for (const d of defaults) set.add(d);
  return Array.from(set);
}
export function getSanitizedDbConfig() {
  return {
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    database: env.db.database,
    passwordSet: env.db.password.length > 0,
    ssl: env.db.ssl,
  };
}

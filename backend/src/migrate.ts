import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load backend/.env explicitly so startup does not depend on the process CWD.
dotenv.config({ path: path.resolve(__dirname, '../.env') });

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

function getDbConfig() {
  const dbUrl = parseDatabaseUrl(process.env.DATABASE_URL || process.env.MYSQL_URL || process.env.DB_URL);
  return {
    host: process.env.DB_HOST || process.env.MYSQL_HOST || process.env.MYSQLHOST || dbUrl?.host || 'localhost',
    port: Number(process.env.DB_PORT || process.env.MYSQL_PORT || process.env.MYSQLPORT || dbUrl?.port || 3306),
    user: process.env.DB_USER || process.env.MYSQL_USER || process.env.MYSQLUSER || dbUrl?.user || 'root',
    password: process.env.DB_PASSWORD ?? process.env.MYSQL_PASSWORD ?? process.env.MYSQL_ROOT_PASSWORD ?? process.env.DB_PASS ?? dbUrl?.password ?? '',
    database: process.env.DB_NAME || process.env.MYSQL_DATABASE || process.env.MYSQLDATABASE || dbUrl?.database || 'bora_messenger',
    ssl: (process.env.DB_SSL || '').toLowerCase() === 'true',
  };
}

function splitSqlStatements(sql: string): string[] {
  const parts: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const prev = sql[i - 1];
    if (ch === "'" && !inDouble && !inBacktick && prev !== '\\') inSingle = !inSingle;
    else if (ch === '"' && !inSingle && !inBacktick && prev !== '\\') inDouble = !inDouble;
    else if (ch === '`' && !inSingle && !inDouble) inBacktick = !inBacktick;

    if (ch === ';' && !inSingle && !inDouble && !inBacktick) {
      const stmt = current.trim();
      if (stmt) parts.push(stmt);
      current = '';
    } else {
      current += ch;
    }
  }
  const tail = current.trim();
  if (tail) parts.push(tail);
  return parts.filter((s) => s.replace(/--.*$/gm, '').trim().length > 0);
}

function isIdempotentDbError(err: any): boolean {
  const code = err?.code;
  const msg = String(err?.message || '');
  return (
    code === 'ER_DUP_FIELDNAME' ||
    code === 'ER_DUP_KEYNAME' ||
    code === 'ER_TABLE_EXISTS_ERROR' ||
    code === 'ER_DUP_INDEX' ||
    code === 'ER_CANT_DROP_FIELD_OR_KEY' ||
    msg.includes('Duplicate column') ||
    msg.includes('Duplicate key name') ||
    msg.includes('already exists')
  );
}

export async function runMigrations(opts: { silent?: boolean } = {}) {
  const log = opts.silent ? (..._args: any[]) => {} : console.log;
  const cfg = getDbConfig();

  const adminConn = await mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    multipleStatements: true,
    connectTimeout: 15000,
    allowPublicKeyRetrieval: true,
    ...(cfg.ssl ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } as any } : {}),
  });
  try {
    await adminConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${cfg.database.replace(/`/g, '``')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await adminConn.end();
  }

  const conn = await mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    multipleStatements: true,
    connectTimeout: 15000,
    allowPublicKeyRetrieval: true,
    ...(cfg.ssl ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } as any } : {}),
  });

  try {
    const candidates = [
      path.resolve(process.cwd(), 'migrations'),
      path.resolve(path.dirname(new URL(import.meta.url).pathname), '../migrations'),
      path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../migrations'),
    ];
    const migrationsDir = candidates.find((p) => fs.existsSync(p));
    if (!migrationsDir) {
      throw new Error(`Migrations directory not found. Tried: ${candidates.join(', ')}`);
    }
    const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();

    for (const file of files) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
      const statements = splitSqlStatements(sql);
      let appliedCount = 0;
      let skippedCount = 0;

      for (const statement of statements) {
        try {
          await conn.query(statement);
          appliedCount++;
        } catch (err: any) {
          if (isIdempotentDbError(err)) {
            skippedCount++;
          } else {
            const detail = err?.code ? `${err.code}: ${err.message}` : String(err?.message || err);
            throw new Error(`Migration ${file} failed: ${detail}`);
          }
        }
      }

      if (skippedCount > 0 && appliedCount === 0) {
        log(`Skipped ${file} (already applied)`);
      } else if (skippedCount > 0) {
        log(`Applied ${file} (${appliedCount} statements, ${skippedCount} already applied)`);
      } else {
        log(`Applied ${file}`);
      }
    }

    log('Migration completed successfully.');
  } finally {
    await conn.end();
  }
}

async function main() {
  const cfg = getDbConfig();
  console.log(`[migrate] Connecting to MySQL ${cfg.host}:${cfg.port} db=${cfg.database} user=${cfg.user} passwordSet=${cfg.password.length > 0} ssl=${cfg.ssl}`);
  await runMigrations();
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
const self = path.resolve(new URL(import.meta.url).pathname);
const isDirectRun = entry === self || /migrate\.(ts|js)$/.test(entry);
if (isDirectRun) {
  main().catch((err) => {
    console.error('Migration failed:', err?.message || err);
    process.exit(1);
  });
}

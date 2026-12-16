import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

async function main() {
  const host = process.env.DB_HOST || 'localhost';
  const port = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD || '';
  const database = process.env.DB_NAME || 'bora_messenger';

  // Create DB if needed
  const adminConn = await mysql.createConnection({ host, port, user, password, multipleStatements: true, allowPublicKeyRetrieval: true });
  await adminConn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await adminConn.end();

  const conn = await mysql.createConnection({ host, port, user, password, database, multipleStatements: true, allowPublicKeyRetrieval: true });

  const migrationsDir = path.resolve(process.cwd(), 'migrations');
  const files = fs.readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
    try {
      await conn.query(sql);
      console.log(`Applied ${file}`);
    } catch (err: any) {
      // Tolerate idempotent re-runs (duplicate column/index/table already exists)
      const code = err?.code;
      const msg = String(err?.message || '');
      if (code === 'ER_DUP_FIELDNAME' || code === 'ER_DUP_KEYNAME' || code === 'ER_TABLE_EXISTS_ERROR' || msg.includes('Duplicate column') || msg.includes('already exists')) {
        console.log(`Skipped ${file} (already applied)`);
      } else {
        throw err;
      }
    }
  }

  await conn.end();
  console.log('Migration completed successfully.');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});

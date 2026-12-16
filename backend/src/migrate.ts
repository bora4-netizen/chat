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
  const sqlPath = path.resolve(process.cwd(), 'migrations/001_init.sql');
  const sql = fs.readFileSync(sqlPath, 'utf-8');
  await conn.query(sql);

  const sqlPath2 = path.resolve(process.cwd(), 'migrations/002_calls.sql');
  const sql2 = fs.readFileSync(sqlPath2, 'utf-8');
  await conn.query(sql2);
  await conn.end();
  console.log('Migration completed successfully.');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});

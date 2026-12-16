import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

dotenv.config();

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'bora_messenger',
    allowPublicKeyRetrieval: true,
  });

  const email = process.env.ADMIN_EMAIL || 'admin@bora.local';
  const phone = process.env.ADMIN_PHONE || '+10000000000';
  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD || 'Admin@12345';
  const displayName = process.env.ADMIN_NAME || 'BORA Admin';

  const [existing] = await conn.query<any[]>(`SELECT id FROM users WHERE email = ? OR username = ? LIMIT 1`, [email, username]);
  if (existing[0]) {
    console.log('Admin user already exists.');
    await conn.end();
    return;
  }

  const id = crypto.randomUUID();
  const hash = await bcrypt.hash(password, 12);
  await conn.execute(
    `INSERT INTO users (id, email, phone, username, password_hash, is_admin) VALUES (?, ?, ?, ?, ?, 1)`,
    [id, email, phone, username, hash]
  );
  await conn.execute(`INSERT INTO user_profiles (user_id, display_name, status_message) VALUES (?, ?, ?)`, [id, displayName, 'BORA Messenger administrator']);
  await conn.end();
  console.log('Admin user created:');
  console.log(`  Email: ${email}`);
  console.log(`  Username: ${username}`);
  console.log(`  Password: ${password}`);
}

main().catch((err) => { console.error(err); process.exit(1); });

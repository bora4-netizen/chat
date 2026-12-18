import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { hashPassword, newId, sha256, signToken, verifyPassword } from '../utils/auth.js';
import { requireAuth } from '../middleware/auth.js';
import { env } from '../config/env.js';

export const authRouter = Router();

function normalizeCambodianPhone(input: string) {
  let p = input.trim().replace(/[\s\-()]/g, '');
  if (p.startsWith('+855')) p = '+855' + p.slice(4);
  else if (p.startsWith('855')) p = '+855' + p.slice(3);
  else if (p.startsWith('0')) p = '+855' + p.slice(1);
  else if (/^\d{8,9}$/.test(p)) p = '+855' + p;
  return p;
}

function isValidCambodianPhone(phone: string) {
  // Cambodian mobile numbers in international format: +855 + 8-9 digits (without leading 0)
  return /^\+855\d{8,9}$/.test(phone);
}

function isGmailAddress(email: string) {
  return /^[a-zA-Z0-9._%+-]+@gmail\.com$/i.test(email.trim());
}

const registerSchema = z.object({
  displayName: z.string().min(2).max(100),
  username: z.string().min(3).max(50).regex(/^[a-zA-Z0-9_\.]+$/, 'Username may contain letters, numbers, dots, and underscores'),
  email: z.string().email().refine(isGmailAddress, 'Please use a valid Gmail address (example@gmail.com).'),
  phone: z.string()
    .transform(normalizeCambodianPhone)
    .refine(isValidCambodianPhone, 'Please enter a valid Cambodian phone number (8-9 digits after +855).'),
  password: z.string().min(8).max(100),
});

authRouter.post('/register', asyncHandler(async (req, res) => {
  const data = registerSchema.parse(req.body);
  const id = newId();
  const passwordHash = await hashPassword(data.password);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      `INSERT INTO users (id, email, phone, username, password_hash) VALUES (?, ?, ?, ?, ?)`,
      [id, data.email.toLowerCase(), data.phone, data.username.toLowerCase(), passwordHash]
    );
    await conn.execute(
      `INSERT INTO user_profiles (user_id, display_name) VALUES (?, ?)`,
      [id, data.displayName]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  const token = signToken({ userId: id });
  res.status(201).json({ token, user: await getUserById(id) });
}));

const loginSchema = z.object({
  identifier: z.string().min(1), // email, phone, or username
  password: z.string().min(1),
});

authRouter.post('/login', asyncHandler(async (req, res) => {
  const { identifier, password } = loginSchema.parse(req.body);
  const rawIdent = identifier.trim();
  const ident = rawIdent.toLowerCase();
  const phoneCandidate = normalizeCambodianPhone(rawIdent);

  // If the user entered an email, require a real Gmail address.
  if (rawIdent.includes('@') && !isGmailAddress(rawIdent)) {
    return res.status(400).json({ message: 'Please use a valid Gmail address (example@gmail.com).' });
  }
  const [rows] = await pool.query<any[]>(
    `SELECT u.id, u.password_hash FROM users u
     WHERE LOWER(u.email) = ? OR LOWER(u.username) = ? OR u.phone = ? OR u.phone = ?
     LIMIT 1`,
    [ident, ident, rawIdent, phoneCandidate]
  );
  const user = rows[0];
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return res.status(401).json({ message: 'Invalid credentials' });
  }
  const token = signToken({ userId: user.id });
  res.json({ token, user: await getUserById(user.id) });
}));

authRouter.post('/logout', (_req, res) => {
  // JWT is stateless; client drops token.
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const user = await getUserById(req.user!.userId);
  if (!user) return res.status(404).json({ message: 'User not found' });
  res.json({ user });
}));

const forgotSchema = z.object({ email: z.string().email().refine(isGmailAddress, 'Please use a valid Gmail address (example@gmail.com).') });
authRouter.post('/forgot-password', asyncHandler(async (req, res) => {
  const { email } = forgotSchema.parse(req.body);
  const [rows] = await pool.query<any[]>(`SELECT id, email FROM users WHERE LOWER(email) = ? LIMIT 1`, [email.toLowerCase()]);
  const user = rows[0];
  // Always respond ok to avoid account enumeration
  if (!user) return res.json({ ok: true, message: 'If the account exists, a reset link was created.' });

  const rawToken = newId() + newId();
  const tokenHash = sha256(rawToken);
  const id = newId();
  const expiresAt = new Date(Date.now() + 1000 * 60 * 30); // 30 min
  await pool.execute(
    `INSERT INTO password_resets (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)`,
    [id, user.id, tokenHash, expiresAt]
  );
  const resetLink = `${env.appUrl}/reset-password?token=${rawToken}`;
  console.log(`[BORA] Password reset link for ${user.email}: ${resetLink}`);

  const payload: any = { ok: true, message: 'If the account exists, a reset link was created.' };
  if (env.nodeEnv !== 'production') payload.devResetLink = resetLink;
  res.json(payload);
}));

const resetSchema = z.object({
  token: z.string().min(10),
  password: z.string().min(8).max(100),
});
authRouter.post('/reset-password', asyncHandler(async (req, res) => {
  const { token, password } = resetSchema.parse(req.body);
  const tokenHash = sha256(token);
  const [rows] = await pool.query<any[]>(
    `SELECT id, user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW() LIMIT 1`,
    [tokenHash]
  );
  const reset = rows[0];
  if (!reset) return res.status(400).json({ message: 'Invalid or expired reset token' });

  const passwordHash = await hashPassword(password);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(`UPDATE users SET password_hash = ? WHERE id = ?`, [passwordHash, reset.user_id]);
    await conn.execute(`UPDATE password_resets SET used_at = NOW() WHERE id = ?`, [reset.id]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  res.json({ ok: true, message: 'Password updated successfully.' });
}));

export async function getUserById(userId: string) {
  const [rows] = await pool.query<any[]>(
    `SELECT u.id, u.email, u.phone, u.username, u.is_admin, u.last_seen_at, u.created_at,
            p.display_name, p.avatar_url, p.bio, p.status_message
     FROM users u
     JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id = ?
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

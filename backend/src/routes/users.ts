import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { pool } from '../config/db.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { getUserById } from './auth.js';
import { newId } from '../utils/auth.js';

export const usersRouter = Router();

const uploadDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').slice(0, 10);
    cb(null, `${Date.now()}-${newId()}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) return cb(new Error('Only image files are allowed'));
    cb(null, true);
  },
});

usersRouter.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const user = await getUserById(req.user!.userId);
  res.json({ user });
}));

const updateSchema = z.object({
  displayName: z.string().min(2).max(100).optional(),
  bio: z.string().max(280).nullable().optional(),
  statusMessage: z.string().max(140).nullable().optional(),
});

usersRouter.patch('/me', requireAuth, asyncHandler(async (req, res) => {
  const data = updateSchema.parse(req.body);
  const fields: string[] = [];
  const values: any[] = [];
  if (data.displayName !== undefined) { fields.push('display_name = ?'); values.push(data.displayName); }
  if (data.bio !== undefined) { fields.push('bio = ?'); values.push(data.bio); }
  if (data.statusMessage !== undefined) { fields.push('status_message = ?'); values.push(data.statusMessage); }
  if (fields.length === 0) return res.json({ user: await getUserById(req.user!.userId) });
  values.push(req.user!.userId);
  await pool.execute(`UPDATE user_profiles SET ${fields.join(', ')} WHERE user_id = ?`, values);
  res.json({ user: await getUserById(req.user!.userId) });
}));

usersRouter.post('/me/avatar', requireAuth, upload.single('avatar'), asyncHandler(async (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
  const avatarUrl = `/uploads/${req.file.filename}`;
  await pool.execute(`UPDATE user_profiles SET avatar_url = ? WHERE user_id = ?`, [avatarUrl, req.user!.userId]);
  res.json({ user: await getUserById(req.user!.userId) });
}));

// Search users by username/email/phone (registered users only)
usersRouter.get('/search', requireAuth, asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q || q.length < 2) return res.json({ users: [] });
  const like = `%${q}%`;
  const [rows] = await pool.query<any[]>(
    `SELECT u.id, u.username, u.email, u.phone, u.last_seen_at,
            p.display_name, p.avatar_url, p.status_message
     FROM users u
     JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id != ?
       AND (LOWER(u.username) LIKE ? OR LOWER(u.email) LIKE ? OR u.phone LIKE ?)
     LIMIT 20`,
    [req.user!.userId, like, like, like]
  );
  res.json({ users: rows });
}));

usersRouter.get('/:id', requireAuth, asyncHandler(async (req, res) => {
  const [rows] = await pool.query<any[]>(
    `SELECT u.id, u.username, u.last_seen_at, u.created_at,
            p.display_name, p.avatar_url, p.bio, p.status_message
     FROM users u JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id = ? LIMIT 1`,
    [req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ message: 'User not found' });
  res.json({ user: rows[0] });
}));

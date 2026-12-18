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

// Search users by username/display name/email/phone (registered users only)
usersRouter.get('/search', requireAuth, asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q || q.length < 2) return res.json({ users: [] });
  const like = `%${q}%`;
  const me = req.user!.userId;
  const [rows] = await pool.query<any[]>(
    `SELECT u.id, u.username, u.email, u.phone, u.last_seen_at,
            p.display_name, p.avatar_url, p.status_message, p.bio
     FROM users u
     JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id != ?
       AND (
         LOWER(u.username) LIKE ?
         OR LOWER(u.email) LIKE ?
         OR u.phone LIKE ?
         OR LOWER(p.display_name) LIKE ?
       )
     ORDER BY p.display_name ASC
     LIMIT 20`,
    [me, like, like, like, like]
  );
  res.json({ users: rows });
}));

// Relationship-aware profile (for add-friend preview / QR lookup)
usersRouter.get('/:id/profile', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const otherId = String(req.params.id);
  const [rows] = await pool.query<any[]>(
    `SELECT u.id, u.username, u.last_seen_at, u.created_at,
            p.display_name, p.avatar_url, p.bio, p.status_message
     FROM users u JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id = ? LIMIT 1`,
    [otherId]
  );
  if (!rows[0]) return res.status(404).json({ message: 'User not found' });

  const [a, b] = me < otherId ? [me, otherId] : [otherId, me];
  const [[friend]] = await Promise.all([
    pool.query<any[]>(`SELECT id FROM friendships WHERE user_a_id=? AND user_b_id=? LIMIT 1`, [a, b]).then(r => r[0] as any[]),
  ]);
  const [outReqRows] = await pool.query<any[]>(`SELECT id, status FROM friend_requests WHERE sender_id=? AND receiver_id=? AND status='pending' LIMIT 1`, [me, otherId]);
  const [inReqRows] = await pool.query<any[]>(`SELECT id, status FROM friend_requests WHERE sender_id=? AND receiver_id=? AND status='pending' LIMIT 1`, [otherId, me]);
  const [blockedRows] = await pool.query<any[]>(`SELECT id FROM blocked_users WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?) LIMIT 1`, [me, otherId, otherId, me]);

  let relationship: 'self' | 'friends' | 'request_sent' | 'request_received' | 'blocked' | 'none' = 'none';
  if (me === otherId) relationship = 'self';
  else if (blockedRows[0]) relationship = 'blocked';
  else if (friend) relationship = 'friends';
  else if (outReqRows[0]) relationship = 'request_sent';
  else if (inReqRows[0]) relationship = 'request_received';

  res.json({
    user: rows[0],
    relationship,
    requestId: inReqRows[0]?.id || outReqRows[0]?.id || null,
  });
}));

// QR/lookup by username (safe public identifier)
usersRouter.get('/lookup/:username', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const username = String(req.params.username || '').trim().toLowerCase();
  if (!username) return res.status(400).json({ message: 'Username is required.' });
  const [rows] = await pool.query<any[]>(
    `SELECT u.id FROM users u WHERE LOWER(u.username) = ? LIMIT 1`,
    [username]
  );
  if (!rows[0]) return res.status(404).json({ message: 'User not found.' });
  // reuse profile response shape
  req.params.id = rows[0].id;
  // forward logic by querying directly
  const otherId = rows[0].id;
  const [urows] = await pool.query<any[]>(
    `SELECT u.id, u.username, u.last_seen_at, u.created_at,
            p.display_name, p.avatar_url, p.bio, p.status_message
     FROM users u JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id = ? LIMIT 1`,
    [otherId]
  );
  const [a, b] = me < otherId ? [me, otherId] : [otherId, me];
  const [friendRows] = await pool.query<any[]>(`SELECT id FROM friendships WHERE user_a_id=? AND user_b_id=? LIMIT 1`, [a, b]);
  const [outReqRows] = await pool.query<any[]>(`SELECT id, status FROM friend_requests WHERE sender_id=? AND receiver_id=? AND status='pending' LIMIT 1`, [me, otherId]);
  const [inReqRows] = await pool.query<any[]>(`SELECT id, status FROM friend_requests WHERE sender_id=? AND receiver_id=? AND status='pending' LIMIT 1`, [otherId, me]);
  const [blockedRows] = await pool.query<any[]>(`SELECT id FROM blocked_users WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?) LIMIT 1`, [me, otherId, otherId, me]);
  let relationship: 'self' | 'friends' | 'request_sent' | 'request_received' | 'blocked' | 'none' = 'none';
  if (me === otherId) relationship = 'self';
  else if (blockedRows[0]) relationship = 'blocked';
  else if (friendRows[0]) relationship = 'friends';
  else if (outReqRows[0]) relationship = 'request_sent';
  else if (inReqRows[0]) relationship = 'request_received';
  res.json({ user: urows[0], relationship, requestId: inReqRows[0]?.id || outReqRows[0]?.id || null });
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

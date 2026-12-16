import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { newId } from '../utils/auth.js';
import { getOnlineUserIds } from '../socket/index.js';

export const miscRouter = Router();

// Blocked users
miscRouter.get('/blocks', requireAuth, asyncHandler(async (req, res) => {
  const [rows] = await pool.query<any[]>(
    `SELECT b.id, b.blocked_id, b.created_at, u.username, p.display_name, p.avatar_url
     FROM blocked_users b
     JOIN users u ON u.id = b.blocked_id
     JOIN user_profiles p ON p.user_id = u.id
     WHERE b.blocker_id = ?
     ORDER BY b.created_at DESC`,
    [req.user!.userId]
  );
  res.json({ blocked: rows });
}));

miscRouter.post('/blocks', requireAuth, asyncHandler(async (req, res) => {
  const { userId } = z.object({ userId: z.string().uuid() }).parse(req.body);
  const me = req.user!.userId;
  if (userId === me) return res.status(400).json({ message: 'Cannot block yourself.' });
  await pool.execute(
    `INSERT IGNORE INTO blocked_users (id, blocker_id, blocked_id) VALUES (?, ?, ?)`,
    [newId(), me, userId]
  );
  // also remove friendship
  const [a,b] = me < userId ? [me, userId] : [userId, me];
  await pool.execute(`DELETE FROM friendships WHERE user_a_id=? AND user_b_id=?`, [a,b]);
  res.json({ ok: true });
}));

miscRouter.delete('/blocks/:userId', requireAuth, asyncHandler(async (req, res) => {
  await pool.execute(`DELETE FROM blocked_users WHERE blocker_id = ? AND blocked_id = ?`, [req.user!.userId, req.params.userId]);
  res.json({ ok: true });
}));

// Notifications
miscRouter.get('/notifications', requireAuth, asyncHandler(async (req, res) => {
  const [rows] = await pool.query<any[]>(
    `SELECT id, type, title, body, data_json, is_read, created_at
     FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`,
    [req.user!.userId]
  );
  res.json({ notifications: rows });
}));

miscRouter.post('/notifications/read-all', requireAuth, asyncHandler(async (req, res) => {
  await pool.execute(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`, [req.user!.userId]);
  res.json({ ok: true });
}));

// Presence
miscRouter.get('/presence/online', requireAuth, asyncHandler(async (_req, res) => {
  res.json({ userIds: getOnlineUserIds() });
}));

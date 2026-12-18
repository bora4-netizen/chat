import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { newId } from '../utils/auth.js';
import { findOrCreateDirectConversation } from '../services/conversations.js';

export const friendsRouter = Router();

friendsRouter.get('/', requireAuth, asyncHandler(async (req, res) => {
  const userId = req.user!.userId;
  const [rows] = await pool.query<any[]>(
    `SELECT u.id, u.username, u.email, u.phone, u.last_seen_at,
            p.display_name, p.avatar_url, p.status_message, f.created_at as friends_since
     FROM friendships f
     JOIN users u ON u.id = CASE WHEN f.user_a_id = ? THEN f.user_b_id ELSE f.user_a_id END
     JOIN user_profiles p ON p.user_id = u.id
     WHERE f.user_a_id = ? OR f.user_b_id = ?
     ORDER BY p.display_name ASC`,
    [userId, userId, userId]
  );
  res.json({ friends: rows });
}));

// Suggested people (real users; excludes self, friends, blocked, pending requests)
friendsRouter.get('/suggestions', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const limit = Math.min(Number(req.query.limit) || 12, 30);
  const [rows] = await pool.query<any[]>(
    `SELECT u.id, u.username, u.last_seen_at, p.display_name, p.avatar_url, p.status_message, p.bio
     FROM users u
     JOIN user_profiles p ON p.user_id = u.id
     WHERE u.id != ?
       AND NOT EXISTS (
         SELECT 1 FROM friendships f
         WHERE (f.user_a_id = LEAST(u.id, ?) AND f.user_b_id = GREATEST(u.id, ?))
       )
       AND NOT EXISTS (
         SELECT 1 FROM blocked_users b
         WHERE (b.blocker_id = ? AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = ?)
       )
       AND NOT EXISTS (
         SELECT 1 FROM friend_requests fr
         WHERE fr.status = 'pending' AND (
           (fr.sender_id = ? AND fr.receiver_id = u.id) OR (fr.sender_id = u.id AND fr.receiver_id = ?)
         )
       )
     ORDER BY u.created_at DESC
     LIMIT ?`,
    [me, me, me, me, me, me, me, limit]
  );
  res.json({ users: rows });
}));

friendsRouter.get('/requests', requireAuth, asyncHandler(async (req, res) => {
  const userId = req.user!.userId;
  const [incoming] = await pool.query<any[]>(
    `SELECT fr.id, fr.status, fr.created_at, u.id as user_id, u.username, p.display_name, p.avatar_url
     FROM friend_requests fr
     JOIN users u ON u.id = fr.sender_id
     JOIN user_profiles p ON p.user_id = u.id
     WHERE fr.receiver_id = ? AND fr.status = 'pending'
     ORDER BY fr.created_at DESC`,
    [userId]
  );
  const [outgoing] = await pool.query<any[]>(
    `SELECT fr.id, fr.status, fr.created_at, u.id as user_id, u.username, p.display_name, p.avatar_url
     FROM friend_requests fr
     JOIN users u ON u.id = fr.receiver_id
     JOIN user_profiles p ON p.user_id = u.id
     WHERE fr.sender_id = ? AND fr.status = 'pending'
     ORDER BY fr.created_at DESC`,
    [userId]
  );
  res.json({ incoming, outgoing });
}));

const sendSchema = z.object({ userId: z.string().uuid() });

friendsRouter.post('/requests', requireAuth, asyncHandler(async (req, res) => {
  const { userId: targetId } = sendSchema.parse(req.body);
  const me = req.user!.userId;
  if (targetId === me) return res.status(400).json({ message: 'You cannot add yourself.' });

  const [users] = await pool.query<any[]>(`SELECT id FROM users WHERE id = ? LIMIT 1`, [targetId]);
  if (!users[0]) return res.status(404).json({ message: 'User not found.' });

  // block check
  const [blocked] = await pool.query<any[]>(
    `SELECT id FROM blocked_users WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1`,
    [me, targetId, targetId, me]
  );
  if (blocked[0]) return res.status(403).json({ message: 'Cannot send friend request to this user.' });

  const [a, b] = me < targetId ? [me, targetId] : [targetId, me];
  const [existingFriend] = await pool.query<any[]>(
    `SELECT id FROM friendships WHERE user_a_id = ? AND user_b_id = ? LIMIT 1`, [a, b]
  );
  if (existingFriend[0]) return res.status(409).json({ message: 'You are already friends.' });

  // If other side already sent a pending request, auto-accept
  const [reverse] = await pool.query<any[]>(
    `SELECT id FROM friend_requests WHERE sender_id = ? AND receiver_id = ? AND status = 'pending' LIMIT 1`,
    [targetId, me]
  );
  if (reverse[0]) {
    await acceptRequest(reverse[0].id, me);
    const conversation = await findOrCreateDirectConversation(me, targetId);
    return res.json({ ok: true, accepted: true, conversationId: conversation.id });
  }

  const [existing] = await pool.query<any[]>(
    `SELECT id, status FROM friend_requests WHERE sender_id = ? AND receiver_id = ? LIMIT 1`,
    [me, targetId]
  );
  if (existing[0]) {
    if (existing[0].status === 'pending') return res.status(409).json({ message: 'Friend request already sent.' });
    // Re-open a previously rejected request
    await pool.execute(`UPDATE friend_requests SET status = 'pending', updated_at = NOW() WHERE id = ?`, [existing[0].id]);
    return res.json({ ok: true, requestId: existing[0].id });
  }

  const id = newId();
  await pool.execute(
    `INSERT INTO friend_requests (id, sender_id, receiver_id, status) VALUES (?, ?, ?, 'pending')`,
    [id, me, targetId]
  );

  // notification
  await pool.execute(
    `INSERT INTO notifications (id, user_id, type, title, body, data_json)
     VALUES (?, ?, 'friend_request', 'New friend request', 'You received a new friend request.', JSON_OBJECT('requestId', ?, 'fromUserId', ?))`,
    [newId(), targetId, id, me]
  );

  res.status(201).json({ ok: true, requestId: id });
}));

friendsRouter.post('/requests/:id/accept', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const requestId = String(req.params.id);
  const [rows] = await pool.query<any[]>(`SELECT * FROM friend_requests WHERE id = ? LIMIT 1`, [requestId]);
  const fr = rows[0];
  if (!fr || fr.receiver_id !== me) return res.status(404).json({ message: 'Friend request not found.' });
  if (fr.status !== 'pending') return res.status(400).json({ message: 'Request is not pending.' });

  await acceptRequest(requestId, me);
  const conversation = await findOrCreateDirectConversation(fr.sender_id, fr.receiver_id);

  await pool.execute(
    `INSERT INTO notifications (id, user_id, type, title, body, data_json)
     VALUES (?, ?, 'friend_accept', 'Friend request accepted', 'Your friend request was accepted.', JSON_OBJECT('userId', ?))`,
    [newId(), fr.sender_id, me]
  );

  res.json({ ok: true, conversationId: conversation.id });
}));

friendsRouter.post('/requests/:id/reject', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const [rows] = await pool.query<any[]>(`SELECT * FROM friend_requests WHERE id = ? LIMIT 1`, [String(req.params.id)]);
  const fr = rows[0];
  if (!fr || fr.receiver_id !== me) return res.status(404).json({ message: 'Friend request not found.' });
  if (fr.status !== 'pending') return res.status(400).json({ message: 'Request is not pending.' });
  await pool.execute(`UPDATE friend_requests SET status = 'rejected' WHERE id = ?`, [fr.id]);
  res.json({ ok: true });
}));

// Cancel an outgoing pending request (sender side)
friendsRouter.post('/requests/:id/cancel', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const [rows] = await pool.query<any[]>(`SELECT * FROM friend_requests WHERE id = ? LIMIT 1`, [String(req.params.id)]);
  const fr = rows[0];
  if (!fr || fr.sender_id !== me) return res.status(404).json({ message: 'Friend request not found.' });
  if (fr.status !== 'pending') return res.status(400).json({ message: 'Request is not pending.' });
  await pool.execute(`DELETE FROM friend_requests WHERE id = ?`, [fr.id]);
  res.json({ ok: true });
}));

friendsRouter.delete('/:userId', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const other = String(String(req.params.userId));
  const [a, b] = me < other ? [me, other] : [other, me];
  await pool.execute(`DELETE FROM friendships WHERE user_a_id = ? AND user_b_id = ?`, [a, b]);
  res.json({ ok: true });
}));

async function acceptRequest(requestId: string, _receiverId: string) {
  const [rows] = await pool.query<any[]>(`SELECT * FROM friend_requests WHERE id = ? LIMIT 1`, [requestId]);
  const fr = rows[0];
  if (!fr) throw new Error('Request not found');
  const [a, b] = fr.sender_id < fr.receiver_id ? [fr.sender_id, fr.receiver_id] : [fr.receiver_id, fr.sender_id];
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(`UPDATE friend_requests SET status = 'accepted' WHERE id = ?`, [requestId]);
    // insert friendship if not exists
    await conn.execute(
      `INSERT IGNORE INTO friendships (id, user_a_id, user_b_id) VALUES (?, ?, ?)`,
      [newId(), a, b]
    );
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

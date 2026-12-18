import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { pool } from '../config/db.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { newId } from '../utils/auth.js';
import { findOrCreateDirectConversation, isConversationMember } from '../services/conversations.js';
import { emitToConversation, emitToUser } from '../socket/index.js';

export const conversationsRouter = Router();

const uploadDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
const attachmentUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => {
      const safe = (file.originalname || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
      cb(null, `${Date.now()}-${newId()}-${safe}`);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB (supports short videos)
});

// List conversations for current user
conversationsRouter.get('/', requireAuth, asyncHandler(async (req, res) => {
  const userId = req.user!.userId;
  const [rows] = await pool.query<any[]>(
    `SELECT c.id, c.type, c.title, c.created_at, c.updated_at,
            cm.is_muted, cm.last_read_at
     FROM conversation_members cm
     JOIN conversations c ON c.id = cm.conversation_id
     WHERE cm.user_id = ?
     ORDER BY c.updated_at DESC`,
    [userId]
  );

  const conversations = [];
  for (const c of rows) {
    const [members] = await pool.query<any[]>(
      `SELECT u.id, u.username, u.last_seen_at, p.display_name, p.avatar_url, p.status_message
       FROM conversation_members cm
       JOIN users u ON u.id = cm.user_id
       JOIN user_profiles p ON p.user_id = u.id
       WHERE cm.conversation_id = ?`,
      [c.id]
    );
    const [lastMsgRows] = await pool.query<any[]>(
      `SELECT m.id, m.body, m.type, m.sender_id, m.created_at, m.is_deleted
       FROM messages m WHERE m.conversation_id = ? ORDER BY m.created_at DESC LIMIT 1`,
      [c.id]
    );
    const lastMessage = lastMsgRows[0] || null;
    const [unreadRows] = await pool.query<any[]>(
      `SELECT COUNT(*) as cnt FROM messages m
       WHERE m.conversation_id = ? AND m.sender_id != ?
         AND m.created_at > COALESCE(?, '1970-01-01')`,
      [c.id, userId, c.last_read_at]
    );
    conversations.push({
      ...c,
      members,
      lastMessage,
      unreadCount: Number(unreadRows[0]?.cnt || 0),
    });
  }

  res.json({ conversations });
}));

// Create or get direct conversation
const directSchema = z.object({ userId: z.string().uuid() });
conversationsRouter.post('/direct', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const { userId } = directSchema.parse(req.body);
  if (userId === me) return res.status(400).json({ message: 'Cannot create conversation with yourself.' });
  // must be friends (or allow? spec says "Start a conversation after a friend request is accepted")
  const [a, b] = me < userId ? [me, userId] : [userId, me];
  const [friendship] = await pool.query<any[]>(`SELECT id FROM friendships WHERE user_a_id=? AND user_b_id=? LIMIT 1`, [a,b]);
  if (!friendship[0]) return res.status(403).json({ message: 'You can only message friends.' });
  const conv = await findOrCreateDirectConversation(me, userId);
  res.json({ conversation: { id: conv.id } });
}));

// Create group
const groupSchema = z.object({
  title: z.string().min(1).max(120),
  memberIds: z.array(z.string().uuid()).min(1).max(50),
});
conversationsRouter.post('/group', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const { title, memberIds } = groupSchema.parse(req.body);
  const uniqueMembers = Array.from(new Set(memberIds.filter(id => id !== me)));
  if (uniqueMembers.length < 1) return res.status(400).json({ message: 'Select at least one other member.' });

  const convId = newId();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(`INSERT INTO conversations (id, type, title, created_by) VALUES (?, 'group', ?, ?)`, [convId, title, me]);
    await conn.execute(
      `INSERT INTO conversation_members (id, conversation_id, user_id, role) VALUES (?, ?, ?, 'owner')`,
      [newId(), convId, me]
    );
    for (const memberId of uniqueMembers) {
      // ensure user exists
      await conn.execute(
        `INSERT INTO conversation_members (id, conversation_id, user_id, role)
         SELECT ?, ?, u.id, 'member' FROM users u WHERE u.id = ?`,
        [newId(), convId, memberId]
      );
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  res.status(201).json({ conversation: { id: convId, type: 'group', title } });
}));

// Get messages
conversationsRouter.get('/:id/messages', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(String(req.params.id));
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  const limit = Math.min(Number(req.query.limit) || 50, 100);
  const before = req.query.before ? String(req.query.before) : null;

  let query = `SELECT m.id, m.conversation_id, m.sender_id, m.type, m.body, m.reply_to_id,
                      m.is_edited, m.is_deleted, m.created_at, m.updated_at, m.client_id, m.expires_at,
                      p.display_name as sender_name, p.avatar_url as sender_avatar
               FROM messages m
               JOIN user_profiles p ON p.user_id = m.sender_id
               WHERE m.conversation_id = ? AND (m.expires_at IS NULL OR m.expires_at > NOW())`;
  const params: any[] = [convId];
  if (before) { query += ` AND m.created_at < ?`; params.push(before); }
  query += ` ORDER BY m.created_at DESC LIMIT ?`;
  params.push(limit);

  const [rows] = await pool.query<any[]>(query, params);
  const messages = rows.reverse();

  // Attachments + reactions + pins
  for (const m of messages) {
    const [atts] = await pool.query<any[]>(
      `SELECT id, file_name, file_path, mime_type, size_bytes FROM message_attachments WHERE message_id = ?`,
      [m.id]
    );
    m.attachments = atts;
    // reply preview
    if (m.reply_to_id) {
      const [r] = await pool.query<any[]>(`SELECT id, body, sender_id, is_deleted FROM messages WHERE id = ? LIMIT 1`, [m.reply_to_id]);
      m.reply_to = r[0] || null;
    } else {
      m.reply_to = null;
    }
    try { m.reactions = await getReactionsForMessage(m.id); } catch { m.reactions = []; }
    try { m.pin = await getPinForMessage(m.id); } catch { m.pin = null; }
  }
  res.json({ messages });
}));

// Send message (HTTP)
const sendSchema = z.object({
  body: z.string().max(5000).optional().default(''),
  type: z.enum(['text','image','file']).optional().default('text'),
  replyToId: z.string().uuid().optional().nullable(),
  clientId: z.string().min(1).max(64).optional().nullable(),
});
conversationsRouter.post('/:id/messages', requireAuth, attachmentUpload.single('file'), asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(String(req.params.id));
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });

  // block check for direct conversations
  const [members] = await pool.query<any[]>(`SELECT user_id FROM conversation_members WHERE conversation_id = ?`, [convId]);
  const [convRows] = await pool.query<any[]>(`SELECT type FROM conversations WHERE id = ? LIMIT 1`, [convId]);
  if (convRows[0]?.type === 'direct') {
    const other = members.find((m: any) => m.user_id !== me);
    if (other) {
      const [blocked] = await pool.query<any[]>(
        `SELECT id FROM blocked_users WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?) LIMIT 1`,
        [me, other.user_id, other.user_id, me]
      );
      if (blocked[0]) return res.status(403).json({ message: 'You cannot message this user.' });
    }
  }

  const parsed = sendSchema.parse({
    body: req.body.body,
    type: req.body.type || (req.file ? (req.file.mimetype.startsWith('image/') ? 'image' : 'file') : 'text'),
    replyToId: req.body.replyToId || null,
    clientId: req.body.clientId || null,
  });
  const body = (parsed.body || '').trim();
  if (!body && !req.file) return res.status(400).json({ message: 'Message cannot be empty.' });

  // Idempotency: if this clientId was already created by this sender, return the existing message.
  if (parsed.clientId) {
    const [existing] = await pool.query<any[]>(
      `SELECT id FROM messages WHERE sender_id = ? AND client_id = ? AND conversation_id = ? LIMIT 1`,
      [me, parsed.clientId, convId]
    );
    if (existing[0]) {
      const message = await getMessageById(existing[0].id);
      return res.status(200).json({ message, duplicate: true });
    }
  }

  const msgId = newId();
  const type = req.file ? (req.file.mimetype.startsWith('image/') ? 'image' : 'file') : (parsed.type || 'text');
  let expiresAt: Date | null = null;
  try {
    const [convSettings] = await pool.query<any[]>(`SELECT disappearing_seconds FROM conversations WHERE id = ? LIMIT 1`, [convId]);
    const sec = Number(convSettings[0]?.disappearing_seconds || 0);
    if (sec > 0) expiresAt = new Date(Date.now() + sec * 1000);
  } catch { /* column may not exist yet */ }
  try {
    await pool.execute(
      `INSERT INTO messages (id, conversation_id, sender_id, type, body, reply_to_id, client_id, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [msgId, convId, me, type, body || null, parsed.replyToId || null, parsed.clientId || null, expiresAt]
    );
  } catch (err: any) {
    // Race-safe idempotency: if duplicate client_id, return existing message
    if (parsed.clientId && (err?.code === 'ER_DUP_ENTRY' || String(err?.message || '').includes('Duplicate'))) {
      const [existing] = await pool.query<any[]>(
        `SELECT id FROM messages WHERE sender_id = ? AND client_id = ? AND conversation_id = ? LIMIT 1`,
        [me, parsed.clientId, convId]
      );
      if (existing[0]) {
        const message = await getMessageById(existing[0].id);
        return res.status(200).json({ message, duplicate: true });
      }
    }
    throw err;
  }
  if (req.file) {
    await pool.execute(
      `INSERT INTO message_attachments (id, message_id, file_name, file_path, mime_type, size_bytes) VALUES (?, ?, ?, ?, ?, ?)`,
      [newId(), msgId, req.file.originalname, `/uploads/${req.file.filename}`, req.file.mimetype, req.file.size]
    );
  }
  await pool.execute(`UPDATE conversations SET updated_at = NOW() WHERE id = ?`, [convId]);

  const message = await getMessageById(msgId);
  // emit realtime
  emitToConversation(convId, 'message:new', { message });
  for (const m of members) {
    emitToUser(m.user_id, 'conversation:updated', { conversationId: convId });
  }

  res.status(201).json({ message });
}));

// Edit message
const editSchema = z.object({ body: z.string().min(1).max(5000) });
conversationsRouter.patch('/:id/messages/:messageId', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(String(req.params.id)); const messageId = String(String(req.params.messageId));
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  const { body } = editSchema.parse(req.body);
  const [rows] = await pool.query<any[]>(`SELECT * FROM messages WHERE id = ? AND conversation_id = ? LIMIT 1`, [messageId, convId]);
  const msg = rows[0];
  if (!msg || msg.sender_id !== me) return res.status(404).json({ message: 'Message not found.' });
  if (msg.is_deleted) return res.status(400).json({ message: 'Cannot edit a deleted message.' });
  await pool.execute(`UPDATE messages SET body = ?, is_edited = 1 WHERE id = ?`, [body.trim(), messageId]);
  const message = await getMessageById(messageId);
  emitToConversation(convId, 'message:updated', { message });
  res.json({ message });
}));

// Delete message (soft delete)
conversationsRouter.delete('/:id/messages/:messageId', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(String(req.params.id)); const messageId = String(String(req.params.messageId));
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  const [rows] = await pool.query<any[]>(`SELECT * FROM messages WHERE id = ? AND conversation_id = ? LIMIT 1`, [messageId, convId]);
  const msg = rows[0];
  if (!msg || msg.sender_id !== me) return res.status(404).json({ message: 'Message not found.' });
  await pool.execute(`UPDATE messages SET is_deleted = 1, body = NULL WHERE id = ?`, [messageId]);
  const message = await getMessageById(messageId);
  emitToConversation(convId, 'message:updated', { message });
  res.json({ ok: true });
}));

// Mark as read
conversationsRouter.post('/:id/read', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(String(req.params.id));
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  await pool.execute(`UPDATE conversation_members SET last_read_at = NOW() WHERE conversation_id = ? AND user_id = ?`, [convId, me]);
  // mark message_reads for recent messages
  const [msgs] = await pool.query<any[]>(
    `SELECT id FROM messages WHERE conversation_id = ? AND sender_id != ? ORDER BY created_at DESC LIMIT 100`,
    [convId, me]
  );
  for (const m of msgs) {
    await pool.execute(
      `INSERT IGNORE INTO message_reads (id, message_id, user_id) VALUES (?, ?, ?)`,
      [newId(), m.id, me]
    );
  }
  emitToConversation(convId, 'messages:read', { conversationId: convId, userId: me, readAt: new Date().toISOString() });
  res.json({ ok: true });
}));

// Mute/unmute
conversationsRouter.post('/:id/mute', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(String(req.params.id));
  const muted = !!req.body.muted;
  await pool.execute(`UPDATE conversation_members SET is_muted = ? WHERE conversation_id = ? AND user_id = ?`, [muted ? 1 : 0, convId, me]);
  res.json({ ok: true, muted });
}));

// Delete conversation (remove membership; delete conv if empty)
conversationsRouter.delete('/:id', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(String(req.params.id));
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  await pool.execute(`DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?`, [convId, me]);
  const [remaining] = await pool.query<any[]>(`SELECT COUNT(*) as cnt FROM conversation_members WHERE conversation_id = ?`, [convId]);
  if (Number(remaining[0]?.cnt || 0) === 0) {
    await pool.execute(`DELETE FROM conversations WHERE id = ?`, [convId]);
  }
  res.json({ ok: true });
}));

// Conversation details
conversationsRouter.get('/:id', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(String(req.params.id));
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  const [rows] = await pool.query<any[]>(`SELECT id, type, title, created_by, created_at, updated_at, disappearing_seconds FROM conversations WHERE id = ? LIMIT 1`, [convId]);
  if (!rows[0]) return res.status(404).json({ message: 'Conversation not found.' });
  const [members] = await pool.query<any[]>(
    `SELECT u.id, u.username, u.last_seen_at, p.display_name, p.avatar_url, p.status_message, p.bio
     FROM conversation_members cm JOIN users u ON u.id = cm.user_id JOIN user_profiles p ON p.user_id = u.id
     WHERE cm.conversation_id = ?`, [convId]
  );
  res.json({ conversation: { ...rows[0], members } });
}));

// Search messages in a conversation
conversationsRouter.get('/:id/search', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(String(req.params.id));
  const q = String(req.query.q || '').trim();
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  if (!q) return res.json({ messages: [] });
  const [rows] = await pool.query<any[]>(
    `SELECT m.id, m.body, m.sender_id, m.created_at, m.type, p.display_name as sender_name
     FROM messages m JOIN user_profiles p ON p.user_id = m.sender_id
     WHERE m.conversation_id = ? AND m.is_deleted = 0 AND m.body LIKE ?
     ORDER BY m.created_at DESC LIMIT 50`,
    [convId, `%${q}%`]
  );
  res.json({ messages: rows });
}));

async function getReactionsForMessage(messageId: string) {
  const [rows] = await pool.query<any[]>(
    `SELECT mr.emoji, mr.user_id, p.display_name
     FROM message_reactions mr
     JOIN user_profiles p ON p.user_id = mr.user_id
     WHERE mr.message_id = ?
     ORDER BY mr.created_at ASC`,
    [messageId]
  );
  // aggregate
  const map = new Map<string, { emoji: string; count: number; userIds: string[]; names: string[] }>();
  for (const r of rows) {
    const entry = map.get(r.emoji) || { emoji: r.emoji, count: 0, userIds: [] as string[], names: [] as string[] };
    entry.count++;
    entry.userIds.push(String(r.user_id));
    entry.names.push(String(r.display_name));
    map.set(r.emoji, entry);
  }
  return Array.from(map.values());
}

async function getPinForMessage(messageId: string) {
  const [rows] = await pool.query<any[]>(`SELECT message_id, pinned_by, pinned_at FROM message_pins WHERE message_id = ? LIMIT 1`, [messageId]);
  return rows[0] || null;
}

// Reactions (toggle / change)
const reactionSchema = z.object({ emoji: z.string().min(1).max(16) });
conversationsRouter.post('/:id/messages/:messageId/reactions', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(req.params.id);
  const messageId = String(req.params.messageId);
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  const { emoji } = reactionSchema.parse(req.body);
  const [rows] = await pool.query<any[]>(`SELECT id, conversation_id FROM messages WHERE id = ? AND conversation_id = ? LIMIT 1`, [messageId, convId]);
  if (!rows[0]) return res.status(404).json({ message: 'Message not found.' });

  const [existing] = await pool.query<any[]>(`SELECT id, emoji FROM message_reactions WHERE message_id = ? AND user_id = ? LIMIT 1`, [messageId, me]);
  if (existing[0]) {
    if (existing[0].emoji === emoji) {
      await pool.execute(`DELETE FROM message_reactions WHERE id = ?`, [existing[0].id]);
    } else {
      await pool.execute(`UPDATE message_reactions SET emoji = ?, updated_at = NOW() WHERE id = ?`, [emoji, existing[0].id]);
    }
  } else {
    await pool.execute(`INSERT INTO message_reactions (id, message_id, user_id, emoji) VALUES (?, ?, ?, ?)`, [newId(), messageId, me, emoji]);
  }
  const reactions = await getReactionsForMessage(messageId);
  emitToConversation(convId, 'message:reaction', { conversationId: convId, messageId, reactions });
  res.json({ ok: true, reactions });
}));

conversationsRouter.delete('/:id/messages/:messageId/reactions', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(req.params.id);
  const messageId = String(req.params.messageId);
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  await pool.execute(`DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?`, [messageId, me]);
  const reactions = await getReactionsForMessage(messageId);
  emitToConversation(convId, 'message:reaction', { conversationId: convId, messageId, reactions });
  res.json({ ok: true, reactions });
}));

// Disappearing messages setting
const disappearingSchema = z.object({ seconds: z.number().int().nullable() });
conversationsRouter.post('/:id/disappearing', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(req.params.id);
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  const { seconds } = disappearingSchema.parse(req.body);
  const allowed = [null, 86400, 604800, 2592000];
  if (!allowed.includes(seconds as any)) return res.status(400).json({ message: 'Invalid expiration option.' });
  await pool.execute(`UPDATE conversations SET disappearing_seconds = ? WHERE id = ?`, [seconds, convId]);
  emitToConversation(convId, 'conversation:disappearing', { conversationId: convId, disappearingSeconds: seconds });
  res.json({ ok: true, disappearingSeconds: seconds });
}));

// Pins
conversationsRouter.get('/:id/pins', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(req.params.id);
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  const [rows] = await pool.query<any[]>(
    `SELECT mp.message_id, mp.pinned_by, mp.pinned_at, m.body, m.type, m.sender_id, p.display_name as sender_name
     FROM message_pins mp
     JOIN messages m ON m.id = mp.message_id
     JOIN user_profiles p ON p.user_id = m.sender_id
     WHERE mp.conversation_id = ? AND (m.expires_at IS NULL OR m.expires_at > NOW())
     ORDER BY mp.pinned_at DESC`,
    [convId]
  );
  res.json({ pins: rows });
}));

conversationsRouter.post('/:id/messages/:messageId/pin', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(req.params.id);
  const messageId = String(req.params.messageId);
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  const [rows] = await pool.query<any[]>(`SELECT id FROM messages WHERE id = ? AND conversation_id = ? AND is_deleted = 0 LIMIT 1`, [messageId, convId]);
  if (!rows[0]) return res.status(404).json({ message: 'Message not found.' });
  await pool.execute(`INSERT IGNORE INTO message_pins (id, conversation_id, message_id, pinned_by) VALUES (?, ?, ?, ?)`, [newId(), convId, messageId, me]);
  const [pins] = await pool.query<any[]>(`SELECT mp.message_id, mp.pinned_by, mp.pinned_at, m.body, m.type, m.sender_id, p.display_name as sender_name FROM message_pins mp JOIN messages m ON m.id=mp.message_id JOIN user_profiles p ON p.user_id=m.sender_id WHERE mp.conversation_id = ? ORDER BY mp.pinned_at DESC`, [convId]);
  emitToConversation(convId, 'message:pinned', { conversationId: convId, pins });
  res.json({ ok: true, pins });
}));

conversationsRouter.delete('/:id/messages/:messageId/pin', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const convId = String(req.params.id);
  const messageId = String(req.params.messageId);
  if (!(await isConversationMember(convId, me))) return res.status(403).json({ message: 'Access denied.' });
  await pool.execute(`DELETE FROM message_pins WHERE conversation_id = ? AND message_id = ?`, [convId, messageId]);
  const [pins] = await pool.query<any[]>(`SELECT mp.message_id, mp.pinned_by, mp.pinned_at, m.body, m.type, m.sender_id, p.display_name as sender_name FROM message_pins mp JOIN messages m ON m.id=mp.message_id JOIN user_profiles p ON p.user_id=m.sender_id WHERE mp.conversation_id = ? ORDER BY mp.pinned_at DESC`, [convId]);
  emitToConversation(convId, 'message:pinned', { conversationId: convId, pins });
  res.json({ ok: true, pins });
}));

export async function getMessageById(messageId: string) {
  const [rows] = await pool.query<any[]>(
    `SELECT m.id, m.conversation_id, m.sender_id, m.type, m.body, m.reply_to_id,
            m.is_edited, m.is_deleted, m.created_at, m.updated_at, m.client_id, m.expires_at,
            p.display_name as sender_name, p.avatar_url as sender_avatar
     FROM messages m
     JOIN user_profiles p ON p.user_id = m.sender_id
     WHERE m.id = ? LIMIT 1`,
    [messageId]
  );
  const m = rows[0];
  if (!m) return null;
  const [atts] = await pool.query<any[]>(
    `SELECT id, file_name, file_path, mime_type, size_bytes FROM message_attachments WHERE message_id = ?`,
    [m.id]
  );
  m.attachments = atts;
  if (m.reply_to_id) {
    const [r] = await pool.query<any[]>(`SELECT id, body, sender_id, is_deleted FROM messages WHERE id = ? LIMIT 1`, [m.reply_to_id]);
    m.reply_to = r[0] || null;
  } else {
    m.reply_to = null;
  }
  try { m.reactions = await getReactionsForMessage(m.id); } catch { m.reactions = []; }
  try { m.pin = await getPinForMessage(m.id); } catch { m.pin = null; }
  return m;
}

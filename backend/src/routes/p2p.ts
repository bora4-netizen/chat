import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { requireAuth } from '../middleware/auth.js';
import { newId } from '../utils/auth.js';
import { findOrCreateDirectConversation } from '../services/conversations.js';
import { emitToConversation, emitToUser } from '../socket/index.js';
import { getMessageById } from './conversations.js';

export const p2pRouter = Router();

const syncItemSchema = z.object({
  id: z.string().min(1).max(64), // p2p message id (UUID) used as client_id
  senderId: z.string().uuid(),
  recipientId: z.string().uuid(),
  body: z.string().max(5000).optional().default(''),
  type: z.enum(['text', 'image', 'file']).optional().default('text'),
  createdAt: z.string().optional(),
  conversationId: z.string().optional(), // p2p local conversation id (ignored for server mapping)
});

const syncSchema = z.object({
  messages: z.array(syncItemSchema).min(1).max(200),
});

/**
 * Sync peer-to-peer delivered messages to the server when internet returns.
 * Idempotent: uses (sender_id, client_id) unique constraint to prevent duplicates.
 * Auth: caller must be the sender or recipient of each message.
 */
p2pRouter.post('/sync', requireAuth, asyncHandler(async (req, res) => {
  const me = req.user!.userId;
  const { messages } = syncSchema.parse(req.body);

  const results: Array<{ id: string; ok: boolean; duplicate?: boolean; serverMessageId?: string; error?: string }> = [];

  for (const item of messages) {
    try {
      if (item.senderId !== me && item.recipientId !== me) {
        results.push({ id: item.id, ok: false, error: 'Not a participant' });
        continue;
      }
      const otherId = item.senderId === me ? item.recipientId : item.senderId;
      if (!otherId || otherId === me) {
        results.push({ id: item.id, ok: false, error: 'Invalid recipient' });
        continue;
      }

      // Ensure users are friends (same rule as normal direct messaging)
      const [a, b] = me < otherId ? [me, otherId] : [otherId, me];
      const [friendship] = await pool.query<any[]>(`SELECT id FROM friendships WHERE user_a_id=? AND user_b_id=? LIMIT 1`, [a, b]);
      if (!friendship[0]) {
        results.push({ id: item.id, ok: false, error: 'Users are not friends' });
        continue;
      }

      const conv = await findOrCreateDirectConversation(item.senderId, item.recipientId);

      // Idempotency check
      const [existing] = await pool.query<any[]>(
        `SELECT id FROM messages WHERE sender_id = ? AND client_id = ? LIMIT 1`,
        [item.senderId, item.id]
      );
      if (existing[0]) {
        results.push({ id: item.id, ok: true, duplicate: true, serverMessageId: existing[0].id });
        continue;
      }

      const msgId = newId();
      const body = (item.body || '').trim();
      if (!body && item.type === 'text') {
        results.push({ id: item.id, ok: false, error: 'Empty message' });
        continue;
      }

      try {
        await pool.execute(
          `INSERT INTO messages (id, conversation_id, sender_id, type, body, client_id) VALUES (?, ?, ?, ?, ?, ?)`,
          [msgId, conv.id, item.senderId, item.type || 'text', body || null, item.id]
        );
      } catch (err: any) {
        if (err?.code === 'ER_DUP_ENTRY' || String(err?.message || '').includes('Duplicate')) {
          const [dup] = await pool.query<any[]>(
            `SELECT id FROM messages WHERE sender_id = ? AND client_id = ? LIMIT 1`,
            [item.senderId, item.id]
          );
          results.push({ id: item.id, ok: true, duplicate: true, serverMessageId: dup[0]?.id });
          continue;
        }
        throw err;
      }

      await pool.execute(`UPDATE conversations SET updated_at = NOW() WHERE id = ?`, [conv.id]);

      // Emit realtime so online clients see the synced message
      try {
        const message = await getMessageById(msgId);
        emitToConversation(conv.id, 'message:new', { message, p2pSync: true });
        emitToUser(item.senderId, 'conversation:updated', { conversationId: conv.id });
        emitToUser(item.recipientId, 'conversation:updated', { conversationId: conv.id });
      } catch (emitErr) {
        console.warn('[p2p-sync] emit failed', emitErr);
      }

      results.push({ id: item.id, ok: true, serverMessageId: msgId });
    } catch (err: any) {
      console.error('[p2p-sync] item failed', err);
      results.push({ id: item.id, ok: false, error: 'Server error' });
    }
  }

  res.json({ ok: true, results });
}));

// Capability/feature info for clients (honest)
p2pRouter.get('/capabilities', requireAuth, asyncHandler(async (_req, res) => {
  res.json({
    p2p: {
      serverSync: true,
      webAutoDiscovery: false,
      webManualWebRTC: true,
      nativeBridgeRequiredForAutoDiscovery: true,
      supportedNativeTransports: ['android-nearby-connections', 'ios-multipeer-connectivity'],
      note: 'True offline nearby discovery requires the native Chattera app build. Browser/PWA supports manual WebRTC signaling only.',
    },
  });
}));

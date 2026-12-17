import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { env, getAllowedOrigins } from '../config/env.js';
import { verifyToken } from '../utils/auth.js';
import { pool } from '../config/db.js';
import { isConversationMember } from '../services/conversations.js';
import { newId } from '../utils/auth.js';

let io: Server | null = null;
const onlineUsers = new Map<string, Set<string>>(); // userId -> socketIds
const activeCalls = new Map<string, { callerId: string; calleeId: string; conversationId: string; callId: string; type: string; status: string }>(); // callId -> call info

export function initSocket(httpServer: HttpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: getAllowedOrigins(),
      credentials: true,
    },
  });

  io.use((socket, next) => {
    try {
      const token = (socket.handshake.auth?.token as string) || (socket.handshake.headers.authorization?.toString().replace('Bearer ', '') ?? '');
      if (!token) return next(new Error('Authentication required'));
      const payload = verifyToken(token);
      (socket.data as any).userId = payload.userId;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', async (socket: Socket) => {
    const userId: string = (socket.data as any).userId;
    addOnline(userId, socket.id);
    socket.join(`user:${userId}`);

    try {
      // join all conversation rooms for this user
      const [rows] = await pool.query<any[]>(`SELECT conversation_id FROM conversation_members WHERE user_id = ?`, [userId]);
      for (const r of rows) socket.join(`conv:${r.conversation_id}`);

      // broadcast presence
      socket.broadcast.emit('presence:update', { userId, online: true });
      await pool.execute(`UPDATE users SET last_seen_at = NOW() WHERE id = ?`, [userId]);
    } catch (err) {
      console.error('[socket] connection init failed', { userId, error: (err as any)?.message || err });
    }

    socket.on('conversation:join', async ({ conversationId }: { conversationId: string }) => {
      if (conversationId && await isConversationMember(conversationId, userId)) {
        socket.join(`conv:${conversationId}`);
      }
    });

    socket.on('typing:start', async ({ conversationId }: { conversationId: string }) => {
      if (!conversationId || !(await isConversationMember(conversationId, userId))) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', { conversationId, userId, isTyping: true });
    });

    socket.on('typing:stop', async ({ conversationId }: { conversationId: string }) => {
      if (!conversationId || !(await isConversationMember(conversationId, userId))) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', { conversationId, userId, isTyping: false });
    });

    socket.on('messages:read', async ({ conversationId }: { conversationId: string }) => {
      if (!conversationId || !(await isConversationMember(conversationId, userId))) return;
      await pool.execute(`UPDATE conversation_members SET last_read_at = NOW() WHERE conversation_id = ? AND user_id = ?`, [conversationId, userId]);
      socket.to(`conv:${conversationId}`).emit('messages:read', { conversationId, userId, readAt: new Date().toISOString() });
    });

    // --- Call signaling ---

    socket.on('call:start', async (payload: { conversationId: string; calleeId: string; type: string }) => {
      const callerId = userId;
      const { conversationId, calleeId, type } = payload;

      if (!conversationId || !calleeId || !type) return;
      if (calleeId === callerId) return;
      if (!(await isConversationMember(conversationId, callerId))) return;
      if (!(await isConversationMember(conversationId, calleeId))) return;

      // Check if callee is already in an active call
      const calleeInCall = Array.from(activeCalls.values()).find(c => c.calleeId === calleeId || c.callerId === calleeId);
      if (calleeInCall) {
        socket.emit('call:busy', { conversationId, callId: calleeInCall.callId, reason: 'User is already in a call.' });
        return;
      }

      // Check if caller is already in an active call
      const callerInCall = Array.from(activeCalls.values()).find(c => c.callerId === callerId || c.calleeId === callerId);
      if (callerInCall) {
        socket.emit('call:busy', { conversationId, callId: callerInCall.callId, reason: 'You are already in a call.' });
        return;
      }

      const callId = newId();
      activeCalls.set(callId, { callerId, calleeId, conversationId, callId, type, status: 'ringing' });

      // Save call record as ringing
      await pool.execute(
        `INSERT INTO calls (id, conversation_id, caller_id, callee_id, type, status) VALUES (?, ?, ?, ?, ?, 'ringing')`,
        [callId, conversationId, callerId, calleeId, type]
      );

      // Notify callee
      io?.to(`user:${calleeId}`).emit('call:incoming', {
        callId,
        conversationId,
        callerId,
        type,
        callerName: '', // will be filled by frontend from profile
        startedAt: new Date().toISOString(),
      });

      // Notify caller that call is ringing
      socket.emit('call:ringing', { callId, calleeId, conversationId, type });
    });

    socket.on('call:accept', async (payload: { callId: string }) => {
      const { callId } = payload;
      const call = activeCalls.get(callId);
      if (!call || call.calleeId !== userId) return;

      // Update call status
      await pool.execute(`UPDATE calls SET status = 'answered', answered_at = NOW() WHERE id = ? AND status = 'ringing'`, [callId]);
      call.status = 'answered';

      // Notify both parties
      io?.to(`user:${call.callerId}`).emit('call:accepted', { callId, conversationId: call.conversationId, type: call.type });
      io?.to(`user:${call.calleeId}`).emit('call:accepted', { callId, conversationId: call.conversationId, type: call.type });
    });

    socket.on('call:reject', async (payload: { callId: string }) => {
      const { callId } = payload;
      const call = activeCalls.get(callId);
      if (!call || call.calleeId !== userId) return;

      await pool.execute(`UPDATE calls SET status = 'rejected', ended_at = NOW() WHERE id = ? AND status = 'ringing'`, [callId]);
      activeCalls.delete(callId);

      io?.to(`user:${call.callerId}`).emit('call:rejected', { callId, conversationId: call.conversationId });
    });

    socket.on('call:end', async (payload: { callId: string }) => {
      const { callId } = payload;
      const call = activeCalls.get(callId);
      if (!call) return;

      const now = new Date();
      const startedAt = new Date(); // We don't store started_at in memory easily, compute duration if answered
      let durationSeconds = 0;
      if (call.status === 'answered') {
        // We'll compute duration from DB answered_at if needed; for now set 0
        durationSeconds = 0;
      }

      await pool.execute(
        `UPDATE calls SET status = 'ended', ended_at = NOW(), duration_seconds = ? WHERE id = ?`,
        [durationSeconds, callId]
      );
      activeCalls.delete(callId);

      io?.to(`user:${call.callerId}`).emit('call:ended', { callId, conversationId: call.conversationId });
      io?.to(`user:${call.calleeId}`).emit('call:ended', { callId, conversationId: call.conversationId });
    });

    socket.on('call:missed', async (payload: { callId: string }) => {
      const { callId } = payload;
      const call = activeCalls.get(callId);
      if (!call) return;

      await pool.execute(`UPDATE calls SET status = 'missed', ended_at = NOW() WHERE id = ? AND status = 'ringing'`, [callId]);
      activeCalls.delete(callId);

      io?.to(`user:${call.callerId}`).emit('call:missed', { callId, conversationId: call.conversationId });
      io?.to(`user:${call.calleeId}`).emit('call:missed', { callId, conversationId: call.conversationId });
    });

    // WebRTC signaling relay
    socket.on('call:offer', (payload: { callId: string; sdp: string; to: string }) => {
      const call = activeCalls.get(payload.callId);
      if (!call) return;
      const target = payload.to || (userId === call.callerId ? call.calleeId : call.callerId);
      io?.to(`user:${target}`).emit('call:offer', { callId: payload.callId, sdp: payload.sdp, from: userId });
    });

    socket.on('call:answer', (payload: { callId: string; sdp: string; to: string }) => {
      const call = activeCalls.get(payload.callId);
      if (!call) return;
      const target = payload.to || (userId === call.callerId ? call.calleeId : call.callerId);
      io?.to(`user:${target}`).emit('call:answer', { callId: payload.callId, sdp: payload.sdp, from: userId });
    });

    socket.on('call:ice-candidate', (payload: { callId: string; candidate: string; to: string }) => {
      const call = activeCalls.get(payload.callId);
      if (!call) return;
      const target = payload.to || (userId === call.callerId ? call.calleeId : call.callerId);
      io?.to(`user:${target}`).emit('call:ice-candidate', { callId: payload.callId, candidate: payload.candidate, from: userId });
    });

    socket.on('disconnect', async () => {
      try {
        // End any active calls this user is part of
        const userCalls = Array.from(activeCalls.entries()).filter(([, c]) => c.callerId === userId || c.calleeId === userId);
        for (const [callId, call] of userCalls) {
          await pool.execute(`UPDATE calls SET status = 'ended', ended_at = NOW() WHERE id = ?`, [callId]);
          activeCalls.delete(callId);
          io?.to(`user:${call.callerId}`).emit('call:ended', { callId, conversationId: call.conversationId });
          io?.to(`user:${call.calleeId}`).emit('call:ended', { callId, conversationId: call.conversationId });
        }

        removeOnline(userId, socket.id);
        if (!isOnline(userId)) {
          await pool.execute(`UPDATE users SET last_seen_at = NOW() WHERE id = ?`, [userId]);
          socket.broadcast.emit('presence:update', { userId, online: false, lastSeenAt: new Date().toISOString() });
        }
      } catch (err) {
        removeOnline(userId, socket.id);
        console.error('[socket] disconnect handler failed', { userId, error: (err as any)?.message || err });
      }
    });
  });

  return io;
}

function addOnline(userId: string, socketId: string) {
  const set = onlineUsers.get(userId) || new Set<string>();
  set.add(socketId);
  onlineUsers.set(userId, set);
}
function removeOnline(userId: string, socketId: string) {
  const set = onlineUsers.get(userId);
  if (!set) return;
  set.delete(socketId);
  if (set.size === 0) onlineUsers.delete(userId);
}
export function isOnline(userId: string) {
  return (onlineUsers.get(userId)?.size || 0) > 0;
}
export function getOnlineUserIds() {
  return Array.from(onlineUsers.keys());
}

export function emitToConversation(conversationId: string, event: string, payload: unknown) {
  io?.to(`conv:${conversationId}`).emit(event, payload);
}
export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(`user:${userId}`).emit(event, payload);
}

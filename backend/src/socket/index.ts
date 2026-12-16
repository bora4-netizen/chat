import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import { env } from '../config/env.js';
import { verifyToken } from '../utils/auth.js';
import { pool } from '../config/db.js';
import { isConversationMember } from '../services/conversations.js';

let io: Server | null = null;
const onlineUsers = new Map<string, Set<string>>(); // userId -> socketIds

export function initSocket(httpServer: HttpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: env.clientOrigin,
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

    // join all conversation rooms for this user
    const [rows] = await pool.query<any[]>(`SELECT conversation_id FROM conversation_members WHERE user_id = ?`, [userId]);
    for (const r of rows) socket.join(`conv:${r.conversation_id}`);

    // broadcast presence
    socket.broadcast.emit('presence:update', { userId, online: true });
    await pool.execute(`UPDATE users SET last_seen_at = NOW() WHERE id = ?`, [userId]);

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

    socket.on('disconnect', async () => {
      removeOnline(userId, socket.id);
      if (!isOnline(userId)) {
        await pool.execute(`UPDATE users SET last_seen_at = NOW() WHERE id = ?`, [userId]);
        socket.broadcast.emit('presence:update', { userId, online: false, lastSeenAt: new Date().toISOString() });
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

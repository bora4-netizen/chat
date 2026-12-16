import { pool } from '../config/db.js';
import { newId } from '../utils/auth.js';

export async function findOrCreateDirectConversation(userA: string, userB: string) {
  // Find existing direct conversation with exactly these two members
  const [rows] = await pool.query<any[]>(
    `SELECT c.id
     FROM conversations c
     JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
     JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
     WHERE c.type = 'direct'
     LIMIT 1`,
    [userA, userB]
  );
  if (rows[0]) return { id: rows[0].id };

  const conn = await pool.getConnection();
  const convId = newId();
  try {
    await conn.beginTransaction();
    await conn.execute(
      `INSERT INTO conversations (id, type, created_by) VALUES (?, 'direct', ?)`,
      [convId, userA]
    );
    await conn.execute(
      `INSERT INTO conversation_members (id, conversation_id, user_id, role) VALUES (?, ?, ?, 'member'), (?, ?, ?, 'member')`,
      [newId(), convId, userA, newId(), convId, userB]
    );
    await conn.commit();
    return { id: convId };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

export async function isConversationMember(conversationId: string, userId: string): Promise<boolean> {
  const [rows] = await pool.query<any[]>(
    `SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ? LIMIT 1`,
    [conversationId, userId]
  );
  return !!rows[0];
}

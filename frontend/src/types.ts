export interface User {
  id: string;
  email?: string;
  phone?: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
  bio?: string | null;
  status_message?: string | null;
  last_seen_at?: string | null;
  is_admin?: number;
}

export interface MessageReaction {
  emoji: string;
  count: number;
  userIds: string[];
  names: string[];
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  type: 'text' | 'image' | 'file' | 'system';
  body: string | null;
  reply_to_id?: string | null;
  client_id?: string | null;
  is_edited: number;
  is_deleted: number;
  created_at: string;
  updated_at: string;
  expires_at?: string | null;
  sender_name?: string;
  sender_avatar?: string | null;
  attachments?: Attachment[];
  reply_to?: { id: string; body: string | null; sender_id: string; is_deleted: number } | null;
  reactions?: MessageReaction[];
  pin?: { message_id: string; pinned_by: string; pinned_at: string } | null;
  // Local-only offline fields
  _pending?: boolean;
  _failed?: boolean;
  _error?: string;
}

export interface Attachment {
  id: string;
  file_name: string;
  file_path: string;
  mime_type: string;
  size_bytes: number;
  _local?: boolean;
  _localUrl?: string;
}

export interface Conversation {
  id: string;
  type: 'direct' | 'group';
  title?: string | null;
  created_at: string;
  updated_at: string;
  is_muted?: number;
  last_read_at?: string | null;
  members: User[];
  lastMessage?: Message | null;
  unreadCount?: number;
}

export interface FriendRequest {
  id: string;
  status: string;
  created_at: string;
  user_id: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
}

export interface Call {
  id: string;
  conversation_id: string;
  caller_id: string;
  callee_id: string;
  type: 'voice' | 'video';
  status: 'ringing' | 'answered' | 'missed' | 'rejected' | 'ended' | 'busy';
  started_at: string;
  answered_at?: string | null;
  ended_at?: string | null;
  duration_seconds: number;
  caller_name?: string;
  caller_avatar?: string | null;
  callee_name?: string;
  callee_avatar?: string | null;
}

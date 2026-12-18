export type P2PTransportKind = 'native' | 'webrtc-manual';
export type P2PConnectionState = 'disconnected' | 'connecting' | 'connected';

export interface P2PPeer {
  peerId: string; // stable peer/device id (derived from identity public key)
  userId: string; // Chattera user id
  displayName: string;
  avatarUrl?: string | null;
  transport: P2PTransportKind;
  state: P2PConnectionState;
  lastSeenAt: number;
  publicKeyJwk?: JsonWebKey; // peer's ECDH public key
  trusted: boolean;
}

export interface P2PMessage {
  id: string; // UUID, dedupe key
  conversationId: string; // local p2p conversation id
  senderId: string;
  senderName: string;
  recipientId: string;
  type: 'text' | 'image' | 'file';
  body: string;
  createdAt: string; // ISO
  attachment?: {
    name: string;
    mime: string;
    size: number;
    dataB64?: string; // small files only; native may use blob url
  };
  direction: 'in' | 'out';
  status: 'pending' | 'sent' | 'delivered' | 'failed' | 'received';
  transport: P2PTransportKind;
  syncedToServer: boolean;
}

export interface P2PEnvelope {
  v: 1;
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  recipientId: string;
  type: 'text' | 'image' | 'file';
  body: string; // plaintext inside encrypted payload; envelope carries ciphertext fields
  createdAt: string;
  attachment?: { name: string; mime: string; size: number; dataB64?: string };
  senderPub: JsonWebKey;
}

export interface P2PEncryptedEnvelope {
  v: 1;
  id: string; // message id (plaintext for dedupe/ack)
  senderId: string;
  recipientId: string;
  senderPub: JsonWebKey;
  nonce: string; // base64
  ciphertext: string; // base64
  ts: number;
}

export interface P2PTransportEvents {
  peer_found: (peer: Partial<P2PPeer> & { peerId: string; displayName: string }) => void;
  peer_lost: (peerId: string) => void;
  connected: (peerId: string) => void;
  disconnected: (peerId: string) => void;
  message: (peerId: string, data: string) => void;
  error: (peerId: string | null, error: Error) => void;
}

export interface P2PTransport {
  kind: P2PTransportKind;
  start(): Promise<void>;
  stop(): Promise<void>;
  connect(peerId: string, hint?: any): Promise<void>;
  disconnect(peerId: string): Promise<void>;
  send(peerId: string, data: string): Promise<void>;
  on<K extends keyof P2PTransportEvents>(event: K, handler: P2PTransportEvents[K]): void;
  off<K extends keyof P2PTransportEvents>(event: K, handler: P2PTransportEvents[K]): void;
  getCapabilities(): { autoDiscovery: boolean; offline: boolean; platforms: string; note: string };
}

export interface P2PIdentity {
  userId: string;
  displayName: string;
  publicKeyJwk: JsonWebKey;
  privateKeyJwk: JsonWebKey;
  peerId: string;
}

export function p2pConversationId(a: string, b: string) {
  return `p2p:${[a, b].sort().join(':')}`;
}

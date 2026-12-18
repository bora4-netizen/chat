import { api } from '../api';
import { decryptEnvelope, encryptEnvelope, fingerprintPublicKey, getOrCreateIdentity, randomId } from './crypto';
import { getPeer, listPeers, listP2PMessages, listUnsyncedP2PMessages, markP2PMessageSynced, saveP2PMessage, savePeer, upsertP2PMessage } from './p2pDb';
import { NativeBridgeTransport, getNativeBridge } from './nativeBridge';
import { WebRTCManualTransport } from './webrtcManual';
import type { P2PConnectionState, P2PEncryptedEnvelope, P2PEnvelope, P2PIdentity, P2PMessage, P2PPeer, P2PTransportKind } from './types';
import { p2pConversationId } from './types';

type Listener = () => void;

class P2PManager {
  identity: P2PIdentity | null = null;
  peers = new Map<string, P2PPeer>();
  activeTransport: P2PTransportKind = getNativeBridge() ? 'native' : 'webrtc-manual';
  native = new NativeBridgeTransport();
  webrtc = new WebRTCManualTransport();
  private listeners = new Set<Listener>();
  private started = false;

  subscribe(fn: Listener) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private notify() { for (const fn of this.listeners) { try { fn(); } catch {} } }

  getTransport() { return this.activeTransport === 'native' ? this.native : this.webrtc; }
  getStatus(): P2PConnectionState {
    const anyConnected = [...this.peers.values()].some(p => p.state === 'connected');
    if (anyConnected) return 'connected';
    const anyConnecting = [...this.peers.values()].some(p => p.state === 'connecting');
    if (anyConnecting) return 'connecting';
    return 'disconnected';
  }

  async init(userId: string, displayName: string) {
    this.identity = await getOrCreateIdentity(userId, displayName);
    const stored = await listPeers();
    this.peers.clear();
    for (const p of stored) this.peers.set(p.peerId, { ...p, state: 'disconnected' });
    if (!this.started) {
      this.bindTransport(this.native);
      this.bindTransport(this.webrtc);
      this.started = true;
    }
    // Auto-start native transport when bridge is present (real nearby discovery).
    if (getNativeBridge()) {
      this.activeTransport = 'native';
      try {
        await this.native.start({ userId, displayName });
      } catch (e) {
        console.warn('[p2p] native start failed', e);
      }
    } else {
      this.activeTransport = 'webrtc-manual';
    }
    this.notify();
    return this.identity;
  }

  async startNativeDiscovery() {
    if (!this.identity) throw new Error('P2P not initialized');
    const b = getNativeBridge();
    if (!b) throw new Error('Native P2P bridge not available');
    this.activeTransport = 'native';
    await this.native.start({ userId: this.identity.userId, displayName: this.identity.displayName });
    this.notify();
  }

  async stopNativeDiscovery() {
    await this.native.stop();
    this.notify();
  }

  private bindTransport(t: NativeBridgeTransport | WebRTCManualTransport) {
    t.on('connected', (peerId) => { this.setPeerState(peerId, 'connected'); });
    t.on('disconnected', (peerId) => { this.setPeerState(peerId, 'disconnected'); });
    t.on('message', (peerId, data) => { void this.handleIncoming(peerId, data); });
    t.on('error', (_peerId, err) => { console.warn('[p2p] transport error', err); this.notify(); });
    t.on('peer_found', (p) => {
      const peer: P2PPeer = {
        peerId: p.peerId,
        userId: (p as any).userId || '',
        displayName: p.displayName || 'Nearby user',
        avatarUrl: (p as any).avatarUrl || null,
        transport: t.kind,
        state: 'disconnected',
        lastSeenAt: Date.now(),
        publicKeyJwk: (p as any).publicKeyJwk,
        trusted: false,
      };
      void this.upsertPeer(peer);
    });
    t.on('peer_lost', (peerId) => { this.setPeerState(peerId, 'disconnected'); });
  }

  private async upsertPeer(peer: P2PPeer) {
    const existing = this.peers.get(peer.peerId);
    const merged = { ...existing, ...peer, state: existing?.state || peer.state } as P2PPeer;
    this.peers.set(peer.peerId, merged);
    await savePeer(merged);
    this.notify();
  }

  private setPeerState(peerId: string, state: P2PConnectionState) {
    const p = this.peers.get(peerId);
    if (p) { p.state = state; p.lastSeenAt = Date.now(); void savePeer(p); this.notify(); }
  }

  async addOrUpdatePeer(peer: P2PPeer) { await this.upsertPeer(peer); }

  async trustPeer(peerId: string, publicKeyJwk: JsonWebKey, meta?: Partial<P2PPeer>) {
    const p = this.peers.get(peerId) || {
      peerId, userId: meta?.userId || '', displayName: meta?.displayName || 'Nearby user',
      transport: this.activeTransport, state: 'disconnected' as const, lastSeenAt: Date.now(), trusted: false,
    };
    p.publicKeyJwk = publicKeyJwk;
    p.trusted = true;
    if (meta?.userId) p.userId = meta.userId;
    if (meta?.displayName) p.displayName = meta.displayName;
    await this.upsertPeer(p);
  }

  async confirmPeerTrust(peerId: string) {
    const p = this.peers.get(peerId);
    if (!p) throw new Error('Peer not found');
    if (!p.publicKeyJwk) throw new Error('Peer key not known yet. Exchange handshake first.');
    p.trusted = true;
    await this.upsertPeer(p);
  }

  async handleIncoming(peerId: string, data: string) {
    if (!this.identity) return;
    let parsed: any;
    try { parsed = JSON.parse(data); } catch { return; }
    if (parsed?.kind === 'hello') {
      // Handshake: exchange identity/public key. Key by transport peerId so we can send back.
      const existing = this.peers.get(peerId);
      const sameKey = !!(existing?.publicKeyJwk && parsed.publicKeyJwk && JSON.stringify(existing.publicKeyJwk.x) === JSON.stringify(parsed.publicKeyJwk.x) && JSON.stringify(existing.publicKeyJwk.y) === JSON.stringify(parsed.publicKeyJwk.y));
      const peer: P2PPeer = {
        peerId,
        userId: parsed.userId,
        displayName: parsed.displayName || 'Nearby user',
        avatarUrl: parsed.avatarUrl || null,
        transport: this.activeTransport,
        state: 'connected',
        lastSeenAt: Date.now(),
        publicKeyJwk: parsed.publicKeyJwk,
        trusted: sameKey ? !!existing?.trusted : false, // require explicit confirmation for new keys
      };
      await this.upsertPeer(peer);
      // reply with our hello so the other side learns our key
      try { await this.sendHello(peerId); } catch {}
      return;
    }
    if (parsed?.kind === 'ack') {
      const msg = await listP2PMessages(p2pConversationId(this.identity.userId, parsed.senderId || ''));
      const found = msg.find(m => m.id === parsed.id);
      if (found) { found.status = 'delivered'; await upsertP2PMessage(found); this.notify(); }
      return;
    }
    if (parsed?.v !== 1 || !parsed.ciphertext) return;
    const encrypted = parsed as P2PEncryptedEnvelope;
    // Dedupe early
    // We need to know peer userId for conversation id; try to resolve
    let peer = this.peers.get(peerId);
    if (!peer) {
      // try to find by sender public key fingerprint match
      const all = await listPeers();
      peer = all.find(x => JSON.stringify(x.publicKeyJwk?.x) === JSON.stringify(encrypted.senderPub?.x));
      if (peer) this.peers.set(peer.peerId, peer);
    }
    if (!peer?.publicKeyJwk) {
      // First contact: store key (TOFU) but require explicit fingerprint confirmation.
      const inferredPeerId = peerId;
      const p: P2PPeer = {
        peerId: inferredPeerId,
        userId: encrypted.senderId,
        displayName: 'Nearby user',
        transport: this.activeTransport,
        state: 'connected',
        lastSeenAt: Date.now(),
        publicKeyJwk: encrypted.senderPub,
        trusted: false,
      };
      await this.upsertPeer(p);
      peer = this.peers.get(inferredPeerId);
    }
    // Verify sender public key matches known key
    if (peer?.publicKeyJwk && JSON.stringify(peer.publicKeyJwk.x) !== JSON.stringify(encrypted.senderPub.x)) {
      console.warn('[p2p] rejecting message: sender key mismatch');
      return;
    }
    let envelope: P2PEnvelope;
    try {
      envelope = await decryptEnvelope(encrypted, this.identity);
    } catch (e) {
      console.warn('[p2p] decrypt failed', e);
      return;
    }
    const msg: P2PMessage = {
      id: envelope.id,
      conversationId: envelope.conversationId || p2pConversationId(envelope.senderId, this.identity.userId),
      senderId: envelope.senderId,
      senderName: envelope.senderName,
      recipientId: this.identity.userId,
      type: envelope.type,
      body: envelope.body,
      createdAt: envelope.createdAt,
      attachment: envelope.attachment,
      direction: 'in',
      status: 'received',
      transport: this.activeTransport,
      syncedToServer: false,
    };
    const { duplicate } = await saveP2PMessage(msg);
    // ack
    try { await this.getTransport().send(peerId, JSON.stringify({ kind: 'ack', id: msg.id, senderId: this.identity.userId })); } catch {}
    if (!duplicate) {
      this.notify();
      // best-effort sync to server
      void this.syncPendingToServer();
    }
  }

  async sendHello(peerId: string) {
    if (!this.identity) return;
    const payload = JSON.stringify({
      kind: 'hello',
      peerId: this.identity.peerId,
      userId: this.identity.userId,
      displayName: this.identity.displayName,
      publicKeyJwk: this.identity.publicKeyJwk,
    });
    await this.getTransport().send(peerId, payload);
  }

  async sendText(peer: P2PPeer, body: string): Promise<P2PMessage> {
    if (!this.identity) throw new Error('P2P not initialized');
    if (!peer.publicKeyJwk) throw new Error('Peer key not known. Complete pairing first.');
    if (!peer.trusted) throw new Error('Peer is not trusted. Confirm fingerprint/safety number before sending.');
    const msg: P2PMessage = {
      id: randomId(),
      conversationId: p2pConversationId(this.identity.userId, peer.userId || peer.peerId),
      senderId: this.identity.userId,
      senderName: this.identity.displayName,
      recipientId: peer.userId || peer.peerId,
      type: 'text',
      body,
      createdAt: new Date().toISOString(),
      direction: 'out',
      status: 'pending',
      transport: this.activeTransport,
      syncedToServer: false,
    };
    const envelope: P2PEnvelope = {
      v: 1,
      id: msg.id,
      conversationId: msg.conversationId,
      senderId: msg.senderId,
      senderName: msg.senderName,
      recipientId: msg.recipientId,
      type: msg.type,
      body: msg.body,
      createdAt: msg.createdAt,
      senderPub: this.identity.publicKeyJwk,
    };
    const encrypted = await encryptEnvelope(envelope, this.identity, peer.publicKeyJwk);
    await this.getTransport().send(peer.peerId, JSON.stringify(encrypted));
    msg.status = 'sent';
    await saveP2PMessage(msg);
    this.notify();
    void this.syncPendingToServer();
    return msg;
  }

  async getConversationMessages(peer: P2PPeer): Promise<P2PMessage[]> {
    if (!this.identity) return [];
    return listP2PMessages(p2pConversationId(this.identity.userId, peer.userId || peer.peerId));
  }

  async syncPendingToServer(): Promise<void> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (!this.identity) return;
    const items = await listUnsyncedP2PMessages();
    if (items.length === 0) return;
    // Only sync messages that have real Chattera user IDs (UUIDs). Manual-only peers are kept local until identified.
    const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
    const syncable = items.filter(m => isUuid(m.senderId) && isUuid(m.recipientId));
    if (syncable.length === 0) return;
    try {
      const res = await api.post('/p2p/sync', { messages: syncable.map(m => ({
        id: m.id,
        senderId: m.senderId,
        recipientId: m.recipientId,
        body: m.body,
        type: m.type,
        createdAt: m.createdAt,
        conversationId: m.conversationId,
      })) }, { timeout: 15000 });
      const results = res.data?.results || [];
      for (const r of results) { if (r.id && (r.ok || r.duplicate)) await markP2PMessageSynced(r.id); }
      // if no per-item results but success, mark all
      if (!results.length && res.status === 200) {
        for (const m of syncable) await markP2PMessageSynced(m.id);
      }
      this.notify();
    } catch (e) {
      // offline or server unavailable; will retry later
      console.warn('[p2p] sync failed (will retry later)', e);
    }
  }
}

export const p2pManager = new P2PManager();

import type { P2PTransport, P2PTransportEvents, P2PTransportKind } from './types';

type Handler<K extends keyof P2PTransportEvents> = P2PTransportEvents[K];

interface NativeP2PBridge {
  startDiscovery(opts: { userId: string; displayName: string }): Promise<void>;
  stopDiscovery(): Promise<void>;
  connect(peerId: string): Promise<void>;
  disconnect(peerId: string): Promise<void>;
  send(peerId: string, payloadJson: string): Promise<void>;
  on(event: string, handler: (payload: any) => void): void;
  off?(event: string, handler: (payload: any) => void): void;
  getCapabilities?(): { autoDiscovery: boolean; offline: boolean; platforms: string; note: string };
}

declare global {
  interface Window {
    ChatteraNativeP2P?: NativeP2PBridge;
  }
}

export function getNativeBridge(): NativeP2PBridge | null {
  return typeof window !== 'undefined' && window.ChatteraNativeP2P ? window.ChatteraNativeP2P : null;
}

/**
 * Native bridge transport. Used when the app runs inside a Capacitor/native shell
 * that exposes window.ChatteraNativeP2P (Android Nearby Connections / iOS MultipeerConnectivity).
 *
 * In a normal browser/PWA this transport is unavailable (no fake discovery).
 */
export class NativeBridgeTransport implements P2PTransport {
  kind: P2PTransportKind = 'native';
  private handlers: { [K in keyof P2PTransportEvents]?: Set<Handler<K>> } = {};
  private bound = false;

  getCapabilities() {
    const b = getNativeBridge();
    if (b?.getCapabilities) return b.getCapabilities();
    return {
      autoDiscovery: !!b,
      offline: !!b,
      platforms: b ? 'Native shell' : 'Unavailable in browser/PWA (requires native app shell)',
      note: b ? 'Native nearby transport active.' : 'No native P2P bridge found. Use a native Chattera build for automatic offline nearby discovery.',
    };
  }

  on<K extends keyof P2PTransportEvents>(event: K, handler: Handler<K>) {
    const set = (this.handlers[event] as Set<Handler<K>> | undefined) || new Set<Handler<K>>();
    set.add(handler);
    (this.handlers as any)[event] = set;
  }
  off<K extends keyof P2PTransportEvents>(event: K, handler: Handler<K>) {
    (this.handlers[event] as Set<Handler<K>> | undefined)?.delete(handler);
  }
  private emit<K extends keyof P2PTransportEvents>(event: K, ...args: Parameters<P2PTransportEvents[K]>) {
    const set = this.handlers[event] as Set<any> | undefined;
    if (!set) return;
    for (const fn of set) { try { (fn as any)(...args); } catch (e) { console.error('[p2p-native] handler error', e); } }
  }

  private bindBridgeEvents() {
    if (this.bound) return;
    const b = getNativeBridge();
    if (!b) return;
    this.bound = true;
    b.on('peer_found', (p: any) => this.emit('peer_found', p));
    b.on('peer_lost', (p: any) => this.emit('peer_lost', typeof p === 'string' ? p : p?.peerId));
    b.on('connected', (p: any) => this.emit('connected', typeof p === 'string' ? p : p?.peerId));
    b.on('disconnected', (p: any) => this.emit('disconnected', typeof p === 'string' ? p : p?.peerId));
    b.on('message', (p: any) => this.emit('message', p?.peerId, p?.data));
    b.on('error', (p: any) => this.emit('error', p?.peerId ?? null, new Error(p?.message || 'Native P2P error')));
  }

  async start(opts?: { userId: string; displayName: string }): Promise<void> {
    const b = getNativeBridge();
    if (!b) throw new Error('Native P2P bridge not available. Install the native Chattera app build.');
    this.bindBridgeEvents();
    if (opts?.userId) {
      await b.startDiscovery({ userId: opts.userId, displayName: opts.displayName });
    }
  }
  async stop(): Promise<void> { await getNativeBridge()?.stopDiscovery(); }
  async connect(peerId: string): Promise<void> {
    const b = getNativeBridge(); if (!b) throw new Error('Native P2P bridge not available'); await b.connect(peerId);
  }
  async disconnect(peerId: string): Promise<void> { await getNativeBridge()?.disconnect(peerId); }
  async send(peerId: string, data: string): Promise<void> {
    const b = getNativeBridge(); if (!b) throw new Error('Native P2P bridge not available'); await b.send(peerId, data);
  }
}

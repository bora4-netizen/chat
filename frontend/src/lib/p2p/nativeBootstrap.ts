/**
 * Bridges the Capacitor native plugin (ChatteraP2P) to the window.ChatteraNativeP2P
 * interface expected by the existing P2P manager.
 *
 * This file is safe in web/PWA builds: it only activates when running inside Capacitor native.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

type EventHandler = (payload: any) => void;

interface ChatteraP2PPlugin {
  startDiscovery(options: { userId: string; displayName: string }): Promise<void>;
  stopDiscovery(): Promise<void>;
  connect(options: { peerId: string }): Promise<void>;
  disconnect(options: { peerId: string }): Promise<void>;
  send(options: { peerId: string; data: string }): Promise<void>;
  getCapabilities(): Promise<{ autoDiscovery: boolean; offline: boolean; platforms: string; note: string }>;
  getIdentity?(): Promise<{ publicKey?: string; fingerprint?: string }>;
  addListener(eventName: string, listenerFunc: (event: any) => void): Promise<{ remove: () => Promise<void> }>;
}

const ChatteraP2P = registerPlugin<ChatteraP2PPlugin>('ChatteraP2P');

function installNativeBridge() {
  if (!Capacitor.isNativePlatform()) return;
  if ((window as any).ChatteraNativeP2P) return;

  const listeners = new Map<string, Set<EventHandler>>();
  const emit = (event: string, payload: any) => {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of set) { try { fn(payload); } catch (e) { console.error('[ChatteraP2P bridge]', e); } }
  };

  // Forward native plugin events
  const events = ['peer_found', 'peer_lost', 'connected', 'disconnected', 'message', 'error'];
  for (const ev of events) {
    void ChatteraP2P.addListener(ev, (payload: any) => emit(ev, payload));
  }

  (window as any).ChatteraNativeP2P = {
    async startDiscovery(opts: { userId: string; displayName: string }) {
      await ChatteraP2P.startDiscovery(opts);
    },
    async stopDiscovery() {
      await ChatteraP2P.stopDiscovery();
    },
    async connect(peerId: string) {
      await ChatteraP2P.connect({ peerId });
    },
    async disconnect(peerId: string) {
      await ChatteraP2P.disconnect({ peerId });
    },
    async send(peerId: string, payloadJson: string) {
      await ChatteraP2P.send({ peerId, data: payloadJson });
    },
    on(event: string, handler: EventHandler) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(handler);
    },
    off(event: string, handler: EventHandler) {
      listeners.get(event)?.delete(handler);
    },
    getCapabilities() {
      // Synchronous in our interface; return a safe default and update async.
      return {
        autoDiscovery: true,
        offline: true,
        platforms: Capacitor.getPlatform() === 'android'
          ? 'Android (Nearby Connections) - native'
          : 'iOS (Multipeer Connectivity) - native',
        note: 'Native nearby transport. Discovery/connectivity depends on runtime permissions and radios.',
      };
    },
  };

  console.log('[ChatteraP2P] Native bridge installed for', Capacitor.getPlatform());
}

installNativeBridge();

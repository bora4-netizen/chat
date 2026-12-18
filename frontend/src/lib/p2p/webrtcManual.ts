import type { P2PTransport, P2PTransportEvents, P2PTransportKind } from './types';

type Handler<K extends keyof P2PTransportEvents> = P2PTransportEvents[K];

/**
 * WebRTC DataChannel transport with MANUAL signaling.
 *
 * IMPORTANT: This does NOT discover peers automatically. Browsers cannot do
 * offline nearby discovery. Users must exchange signaling payloads out-of-band
 * (QR code / copy-paste). This works when both devices can reach each other
 * on the same LAN (or any network path the ICE candidates allow) even without
 * internet, as long as signaling is exchanged manually.
 */
export class WebRTCManualTransport implements P2PTransport {
  kind: P2PTransportKind = 'webrtc-manual';
  private handlers: { [K in keyof P2PTransportEvents]?: Set<Handler<K>> } = {};
  private pcs = new Map<string, RTCPeerConnection>();
  private channels = new Map<string, RTCDataChannel>();
  private pendingIce = new Map<string, RTCIceCandidateInit[]>();

  getCapabilities() {
    return {
      autoDiscovery: false,
      offline: true, // data path can be local; signaling is manual
      platforms: 'Browsers with WebRTC (Chrome/Edge/Firefox/Safari). No automatic nearby discovery.',
      note: 'Requires manual QR/copy-paste signaling. No internet needed for data once connected on reachable network path.',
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
    for (const fn of set) { try { (fn as any)(...args); } catch (e) { console.error('[p2p] handler error', e); } }
  }

  async start(): Promise<void> { /* nothing to start; manual */ }
  async stop(): Promise<void> {
    for (const peerId of [...this.pcs.keys()]) await this.disconnect(peerId);
  }

  private ensurePc(peerId: string): RTCPeerConnection {
    let pc = this.pcs.get(peerId);
    if (pc) return pc;
    pc = new RTCPeerConnection({
      iceServers: [], // no STUN/TURN: offline/LAN only. Add STUN when online if desired.
    });
    pc.oniceconnectionstatechange = () => {
      const s = pc!.iceConnectionState;
      if (s === 'connected' || s === 'completed') this.emit('connected', peerId);
      if (s === 'disconnected' || s === 'failed' || s === 'closed') this.emit('disconnected', peerId);
    };
    pc.ondatachannel = (ev) => this.bindChannel(peerId, ev.channel);
    this.pcs.set(peerId, pc);
    return pc;
  }

  private bindChannel(peerId: string, channel: RTCDataChannel) {
    this.channels.set(peerId, channel);
    channel.onopen = () => this.emit('connected', peerId);
    channel.onclose = () => this.emit('disconnected', peerId);
    channel.onerror = () => this.emit('error', peerId, new Error('DataChannel error'));
    channel.onmessage = (ev) => {
      if (typeof ev.data === 'string') this.emit('message', peerId, ev.data);
    };
  }

  private async waitForIceGathering(pc: RTCPeerConnection): Promise<void> {
    if (pc.iceGatheringState === 'complete') return;
    await new Promise<void>((resolve) => {
      const check = () => {
        if (pc.iceGatheringState === 'complete') {
          pc.removeEventListener('icegatheringstatechange', check);
          resolve();
        }
      };
      pc.addEventListener('icegatheringstatechange', check);
      // Fallback timeout: some browsers never report "complete" in odd cases
      setTimeout(() => { pc.removeEventListener('icegatheringstatechange', check); resolve(); }, 4000);
    });
  }

  /** Create an offer SDP payload to show as QR/copy-paste. */
  async createOffer(peerId: string): Promise<string> {
    const pc = this.ensurePc(peerId);
    const channel = pc.createDataChannel('bora-p2p', { ordered: true });
    this.bindChannel(peerId, channel);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.waitForIceGathering(pc);
    return JSON.stringify({ type: 'bora-p2p-offer', peerId, sdp: pc.localDescription });
  }

  /** Accept a remote offer payload and return an answer payload. */
  async acceptOffer(remotePeerId: string, offerPayload: string): Promise<string> {
    const parsed = JSON.parse(offerPayload);
    if (parsed?.type !== 'bora-p2p-offer' || !parsed.sdp) throw new Error('Invalid offer payload');
    const pc = this.ensurePc(remotePeerId);
    await pc.setRemoteDescription(parsed.sdp);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await this.waitForIceGathering(pc);
    return JSON.stringify({ type: 'bora-p2p-answer', peerId: remotePeerId, sdp: pc.localDescription });
  }

  /** Accept a remote answer payload (completes the connection on the offerer side). */
  async acceptAnswer(peerId: string, answerPayload: string): Promise<void> {
    const parsed = JSON.parse(answerPayload);
    if (parsed?.type !== 'bora-p2p-answer' || !parsed.sdp) throw new Error('Invalid answer payload');
    const pc = this.ensurePc(peerId);
    await pc.setRemoteDescription(parsed.sdp);
  }

  // Generic interface (not used for manual flow but kept for completeness)
  async connect(_peerId: string, _hint?: any): Promise<void> {
    // Manual transport uses createOffer/acceptOffer/acceptAnswer instead.
    throw new Error('WebRTC manual transport requires QR/copy-paste signaling. Use createOffer/acceptOffer.');
  }
  async disconnect(peerId: string): Promise<void> {
    try { this.channels.get(peerId)?.close(); } catch {}
    try { this.pcs.get(peerId)?.close(); } catch {}
    this.channels.delete(peerId);
    this.pcs.delete(peerId);
    this.pendingIce.delete(peerId);
    this.emit('disconnected', peerId);
  }
  async send(peerId: string, data: string): Promise<void> {
    const ch = this.channels.get(peerId);
    if (!ch || ch.readyState !== 'open') throw new Error('Peer is not connected');
    ch.send(data);
  }

  isConnected(peerId: string): boolean {
    return this.channels.get(peerId)?.readyState === 'open';
  }
}

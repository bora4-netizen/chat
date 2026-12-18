import { useEffect, useMemo, useState } from 'react';
import { X, Radio, Copy, Check, WifiOff, AlertTriangle, Send, RefreshCw, Link2, Shield, Smartphone } from 'lucide-react';
import { p2pManager } from '../lib/p2p/manager';
import { getNativeBridge } from '../lib/p2p/nativeBridge';
import { fingerprintPublicKey } from '../lib/p2p/crypto';
import type { P2PMessage, P2PPeer } from '../lib/p2p/types';

export function NearbyPanel({ onClose }: { onClose: () => void }) {
  const [peers, setPeers] = useState<P2PPeer[]>([]);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [messages, setMessages] = useState<P2PMessage[]>([]);
  const [text, setText] = useState('');
  const [offerOut, setOfferOut] = useState('');
  const [offerIn, setOfferIn] = useState('');
  const [answerOut, setAnswerOut] = useState('');
  const [answerIn, setAnswerIn] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [myFingerprint, setMyFingerprint] = useState('');
  const [copied, setCopied] = useState('');

  const selectedPeer = useMemo(() => peers.find(p => p.peerId === selectedPeerId) || null, [peers, selectedPeerId]);
  const nativeAvailable = !!getNativeBridge();
  const caps = p2pManager.getTransport().getCapabilities();

  async function refresh() {
    setPeers([...p2pManager.peers.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt));
    if (p2pManager.identity) setMyFingerprint(await fingerprintPublicKey(p2pManager.identity.publicKeyJwk));
    if (selectedPeerId) {
      const peer = p2pManager.peers.get(selectedPeerId);
      if (peer) setMessages(await p2pManager.getConversationMessages(peer));
    }
  }

  useEffect(() => {
    void refresh();
    const unsub = p2pManager.subscribe(() => { void refresh(); });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPeerId]);

  useEffect(() => {
    if (!selectedPeer && peers.length > 0) setSelectedPeerId(peers[0].peerId);
  }, [peers, selectedPeer]);

  async function copy(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setCopied(label); setTimeout(() => setCopied(''), 1500); } catch { setStatus('Copy failed. Select and copy manually.'); }
  }

  async function createOffer() {
    setBusy(true); setStatus('');
    try {
      const peerId = `manual-${Date.now()}`;
      const offer = await p2pManager.webrtc.createOffer(peerId);
      // Pre-register peer shell so state updates are visible
      await p2pManager.addOrUpdatePeer({
        peerId, userId: '', displayName: 'Manual peer (offer created)', transport: 'webrtc-manual',
        state: 'connecting', lastSeenAt: Date.now(), trusted: false,
      });
      setSelectedPeerId(peerId);
      setOfferOut(offer);
      setStatus('Offer created. Copy it and send it to the other device (QR/text). Then paste their answer below.');
    } catch (e: any) {
      setStatus(e?.message || 'Failed to create offer.');
    } finally { setBusy(false); }
  }

  async function acceptOffer() {
    if (!offerIn.trim()) return;
    setBusy(true); setStatus('');
    try {
      const parsed = JSON.parse(offerIn.trim());
      const peerId = parsed.peerId || `manual-${Date.now()}`;
      const answer = await p2pManager.webrtc.acceptOffer(peerId, offerIn.trim());
      await p2pManager.addOrUpdatePeer({
        peerId, userId: '', displayName: 'Manual peer (answer created)', transport: 'webrtc-manual',
        state: 'connecting', lastSeenAt: Date.now(), trusted: false,
      });
      setSelectedPeerId(peerId);
      setAnswerOut(answer);
      setStatus('Answer created. Copy it back to the offerer device.');
    } catch (e: any) {
      setStatus(e?.message || 'Invalid offer payload.');
    } finally { setBusy(false); }
  }

  async function acceptAnswer() {
    if (!answerIn.trim() || !selectedPeerId) { setStatus('Select the pending peer and paste the answer.'); return; }
    setBusy(true); setStatus('');
    try {
      await p2pManager.webrtc.acceptAnswer(selectedPeerId, answerIn.trim());
      setStatus('Answer accepted. Waiting for connection...');
      // send hello after a moment when channel opens; also try now
      setTimeout(() => { void p2pManager.sendHello(selectedPeerId).catch(() => {}); }, 1000);
    } catch (e: any) {
      setStatus(e?.message || 'Invalid answer payload.');
    } finally { setBusy(false); }
  }

  async function sendHello() {
    if (!selectedPeerId) return;
    try { await p2pManager.sendHello(selectedPeerId); setStatus('Identity handshake sent.'); }
    catch (e: any) { setStatus(e?.message || 'Failed to send handshake. Connect first.'); }
  }

  async function sendMessage() {
    if (!selectedPeer || !text.trim()) return;
    setBusy(true); setStatus('');
    try {
      if (!selectedPeer.publicKeyJwk) {
        setStatus('Peer identity key not known yet. Click "Send handshake" after connection opens, or pair via native discovery.');
        return;
      }
      await p2pManager.sendText(selectedPeer, text.trim());
      setText('');
      await refresh();
    } catch (e: any) {
      setStatus(e?.message || 'Failed to send.');
    } finally { setBusy(false); }
  }

  async function manualSync() {
    setBusy(true); setStatus('');
    try {
      await p2pManager.syncPendingToServer();
      setStatus(navigator.onLine ? 'Sync attempted. Duplicates are safely ignored.' : 'Still offline. Will sync when internet returns.');
      await refresh();
    } finally { setBusy(false); }
  }

  const connectionLabel = (s: string) => s === 'connected' ? 'Connected' : s === 'connecting' ? 'Connecting' : 'Disconnected';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3">
      <div className="flex max-h-[95dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#151C2E]">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Radio className="text-cyan-600" size={20} />
            <div>
              <div className="font-semibold text-slate-900 dark:text-white">Nearby P2P Messaging</div>
              <div className="text-xs text-slate-500">Direct device-to-device. No fake discovery.</div>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={18} /></button>
        </div>

        <div className="grid min-h-0 flex-1 gap-0 overflow-hidden lg:grid-cols-[340px_1fr]">
          {/* Left: peers + pairing */}
          <div className="min-h-0 overflow-y-auto border-b border-slate-200 p-4 dark:border-slate-800 lg:border-b-0 lg:border-r">
            <div className={`mb-3 rounded-xl border px-3 py-2 text-xs ${nativeAvailable ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200' : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200'}`}>
              <div className="flex items-start gap-2">
                {nativeAvailable ? <Smartphone size={14} className="mt-0.5 shrink-0" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0" />}
                <div>
                  <div className="font-semibold">{nativeAvailable ? 'Native nearby transport available' : 'Browser/PWA limitation (honest)'}</div>
                  <div className="mt-1">{nativeAvailable
                    ? 'This build exposes a native P2P bridge. Use it for automatic nearby discovery (Nearby Connections / Multipeer Connectivity).'
                    : 'Automatic nearby discovery is NOT possible in a plain browser/PWA. True offline nearby requires a native app (Android Nearby Connections / iOS Multipeer Connectivity). This panel supports manual WebRTC signaling for real device-to-device data when you exchange the pairing code out-of-band.'}
                  </div>
                </div>
              </div>
              {nativeAvailable && (
                <div className="mt-2 flex gap-2">
                  <button disabled={busy} onClick={async () => { setBusy(true); setStatus(''); try { await p2pManager.startNativeDiscovery(); setStatus('Nearby discovery started.'); } catch (e: any) { setStatus(e?.message || 'Failed to start discovery.'); } finally { setBusy(false); } }} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50">Start discovery</button>
                  <button disabled={busy} onClick={async () => { setBusy(true); try { await p2pManager.stopNativeDiscovery(); setStatus('Nearby discovery stopped.'); } finally { setBusy(false); } }} className="rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50 dark:border-slate-700">Stop</button>
                </div>
              )}
            </div>

            <div className="mb-3 rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
              <div className="mb-1 font-semibold text-slate-700 dark:text-slate-200">Your device identity (TOFU fingerprint)</div>
              <div className="flex items-center gap-2">
                <code className="flex-1 break-all rounded bg-slate-100 px-2 py-1 text-[11px] dark:bg-slate-800">{myFingerprint || '...'}</code>
                <button onClick={() => copy(myFingerprint, 'fp')} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800" title="Copy">{copied === 'fp' ? <Check size={14} /> : <Copy size={14} />}</button>
              </div>
              <div className="mt-1 text-slate-500">Compare fingerprints on both devices to confirm identity.</div>
            </div>

            <div className="mb-3 space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">Manual WebRTC pairing (no internet needed for data)</div>
              <button disabled={busy} onClick={createOffer} className="w-full rounded-lg bg-cyan-600 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-700 disabled:opacity-50">1. Create offer (Device A)</button>
              {offerOut && (
                <div className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-medium"><span>Offer payload (copy to Device B)</span><button onClick={() => copy(offerOut, 'offer')} className="p-1">{copied === 'offer' ? <Check size={12}/> : <Copy size={12}/>}</button></div>
                  <textarea readOnly value={offerOut} className="h-20 w-full rounded border border-slate-200 bg-slate-50 p-1 text-[10px] dark:border-slate-700 dark:bg-slate-900" />
                </div>
              )}
              <textarea value={offerIn} onChange={e => setOfferIn(e.target.value)} placeholder="2. Device B: paste offer here" className="h-16 w-full rounded-lg border border-slate-200 p-2 text-[10px] dark:border-slate-700 dark:bg-slate-900" />
              <button disabled={busy || !offerIn.trim()} onClick={acceptOffer} className="w-full rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50 dark:bg-slate-700">2. Accept offer & create answer (Device B)</button>
              {answerOut && (
                <div className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                  <div className="mb-1 flex items-center justify-between text-[11px] font-medium"><span>Answer payload (copy back to Device A)</span><button onClick={() => copy(answerOut, 'answer')} className="p-1">{copied === 'answer' ? <Check size={12}/> : <Copy size={12}/>}</button></div>
                  <textarea readOnly value={answerOut} className="h-20 w-full rounded border border-slate-200 bg-slate-50 p-1 text-[10px] dark:border-slate-700 dark:bg-slate-900" />
                </div>
              )}
              <textarea value={answerIn} onChange={e => setAnswerIn(e.target.value)} placeholder="3. Device A: paste answer here" className="h-16 w-full rounded-lg border border-slate-200 p-2 text-[10px] dark:border-slate-700 dark:bg-slate-900" />
              <button disabled={busy || !answerIn.trim() || !selectedPeerId} onClick={acceptAnswer} className="w-full rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">3. Accept answer (Device A)</button>
              <button disabled={busy || !selectedPeerId} onClick={sendHello} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Send identity handshake</button>
            </div>

            <div className="mb-2 flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">Peers</div>
              <button onClick={() => void manualSync()} className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><RefreshCw size={12}/>Sync</button>
            </div>
            <div className="space-y-2">
              {peers.length === 0 && <div className="rounded-lg border border-dashed border-slate-300 p-3 text-xs text-slate-500 dark:border-slate-700">No peers yet. Use manual pairing above, or use a native build for automatic discovery.</div>}
              {peers.map(p => (
                <button key={p.peerId} onClick={() => setSelectedPeerId(p.peerId)} className={`w-full rounded-lg border px-3 py-2 text-left text-xs ${selectedPeerId === p.peerId ? 'border-cyan-400 bg-cyan-50 dark:bg-cyan-950/20' : 'border-slate-200 dark:border-slate-700'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-800 dark:text-slate-100">{p.displayName || p.peerId}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] ${p.state === 'connected' ? 'bg-emerald-100 text-emerald-700' : p.state === 'connecting' ? 'bg-yellow-100 text-yellow-700' : 'bg-slate-100 text-slate-600'}`}>{connectionLabel(p.state)}</span>
                  </div>
                  <div className="mt-1 truncate text-[10px] text-slate-500">{p.userId ? `User: ${p.userId}` : p.peerId} · {p.transport}{p.trusted ? ' · trusted' : ''}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Right: chat */}
          <div className="flex min-h-0 flex-col">
            <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{selectedPeer ? (selectedPeer.displayName || selectedPeer.peerId) : 'Select a peer'}</div>
                  <div className="text-xs text-slate-500">
                    {selectedPeer ? `${connectionLabel(selectedPeer.state)} · ${selectedPeer.transport} · ${selectedPeer.trusted ? 'trusted' : 'NOT TRUSTED - confirm fingerprint'}` : 'Manual pairing or native discovery required'}
                  </div>
                  {selectedPeer && !selectedPeer.trusted && selectedPeer.publicKeyJwk && (
                    <button onClick={async () => { try { await p2pManager.confirmPeerTrust(selectedPeer.peerId); setStatus('Peer trusted for this device.'); } catch (e: any) { setStatus(e?.message || 'Failed'); } }} className="mt-1 rounded bg-amber-500 px-2 py-1 text-[11px] font-semibold text-white">Confirm fingerprint & trust peer</button>
                  )}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  {selectedPeer && selectedPeer.transport === 'native' && selectedPeer.state !== 'connected' && (
                    <button onClick={async () => { setBusy(true); setStatus(''); try { await p2pManager.getTransport().connect(selectedPeer.peerId); setStatus('Connection requested...'); } catch (e: any) { setStatus(e?.message || 'Connect failed'); } finally { setBusy(false); } }} className="rounded-lg bg-cyan-600 px-2 py-1 text-[11px] font-semibold text-white">Connect</button>
                  )}
                  {selectedPeer && selectedPeer.transport === 'native' && selectedPeer.state === 'connected' && (
                    <button onClick={async () => { setBusy(true); try { await p2pManager.getTransport().disconnect(selectedPeer.peerId); } finally { setBusy(false); } }} className="rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-semibold dark:border-slate-700">Disconnect</button>
                  )}
                  <span className="inline-flex items-center gap-1"><Shield size={12} /> E2E AES-GCM + DTLS</span>
                </div>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-2 bg-slate-50 dark:bg-[#0f1626]">
              {!selectedPeer && <div className="text-sm text-slate-500">No peer selected.</div>}
              {selectedPeer && messages.length === 0 && <div className="text-sm text-slate-500">No local P2P messages yet. Once connected, messages appear here and are stored locally on both devices.</div>}
              {selectedPeer && messages.map(m => (
                <div key={m.id} className={`flex ${m.direction === 'out' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${m.direction === 'out' ? 'bg-cyan-600 text-white' : 'bg-white text-slate-900 dark:bg-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700'}`}>
                    <div className="whitespace-pre-wrap break-words">{m.body}</div>
                    <div className={`mt-1 text-[10px] ${m.direction === 'out' ? 'text-cyan-100' : 'text-slate-400'}`}>
                      {new Date(m.createdAt).toLocaleString()} · {m.status}{m.syncedToServer ? ' · synced' : ' · local'}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-200 p-3 dark:border-slate-800">
              {status && <div className="mb-2 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">{status}</div>}
              <div className="flex gap-2">
                <input
                  value={text}
                  onChange={e => setText(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendMessage(); } }}
                  placeholder={selectedPeer?.state === 'connected' ? 'Type a P2P message...' : 'Connect a peer first...'}
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                  disabled={!selectedPeer || selectedPeer.state !== 'connected' || busy}
                />
                <button onClick={() => void sendMessage()} disabled={!selectedPeer || selectedPeer.state !== 'connected' || busy || !text.trim()} className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                  <Send size={16} /> Send
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1"><WifiOff size={11}/> Works without internet when transport is connected.</span>
                <span className="inline-flex items-center gap-1"><Link2 size={11}/> Syncs to server when internet returns (deduped by message id).</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

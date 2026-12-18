import type { P2PEncryptedEnvelope, P2PEnvelope, P2PIdentity } from './types';

const IDENTITY_KEY = 'bora_p2p_identity_v1';

function bufToB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
function b64ToBuf(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data as unknown as BufferSource));
}

export async function fingerprintPublicKey(jwk: JsonWebKey): Promise<string> {
  const raw = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
  const hash = await sha256(new TextEncoder().encode(raw));
  return Array.from(hash.slice(0, 8)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function derivePeerId(jwk: JsonWebKey): Promise<string> {
  const raw = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
  const hash = await sha256(new TextEncoder().encode(raw));
  return bufToB64(hash.slice(0, 16)).replace(/[^a-zA-Z0-9]/g, '').slice(0, 22);
}

export async function getOrCreateIdentity(userId: string, displayName: string): Promise<P2PIdentity> {
  const existing = localStorage.getItem(IDENTITY_KEY);
  if (existing) {
    try {
      const parsed = JSON.parse(existing) as P2PIdentity;
      if (parsed.userId === userId && parsed.publicKeyJwk && parsed.privateKeyJwk) {
        parsed.displayName = displayName;
        localStorage.setItem(IDENTITY_KEY, JSON.stringify(parsed));
        return parsed;
      }
    } catch { /* regenerate */ }
  }
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const publicKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const privateKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
  const peerId = await derivePeerId(publicKeyJwk);
  const identity: P2PIdentity = { userId, displayName, publicKeyJwk, privateKeyJwk, peerId };
  localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
  return identity;
}

export function getIdentity(): P2PIdentity | null {
  const raw = localStorage.getItem(IDENTITY_KEY);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

async function importPrivateKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
}
async function importPublicKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
}

async function deriveAesKey(privateJwk: JsonWebKey, peerPublicJwk: JsonWebKey): Promise<CryptoKey> {
  const priv = await importPrivateKey(privateJwk);
  const pub = await importPublicKey(peerPublicJwk);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  const hkdfKey = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  // Deterministic salt/info from both public keys so both sides derive same key.
  const a = JSON.stringify({ crv: privateJwk.crv, kty: privateJwk.kty, x: privateJwk.x, y: privateJwk.y });
  const b = JSON.stringify({ crv: peerPublicJwk.crv, kty: peerPublicJwk.kty, x: peerPublicJwk.x, y: peerPublicJwk.y });
  const [p1, p2] = [a, b].sort();
  const salt = await sha256(new TextEncoder().encode('bora-p2p-salt:' + p1 + ':' + p2));
  const info = new TextEncoder().encode('bora-p2p-aes-gcm-v1');
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as unknown as BufferSource, info },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptEnvelope(
  envelope: P2PEnvelope,
  identity: P2PIdentity,
  peerPublicJwk: JsonWebKey
): Promise<P2PEncryptedEnvelope> {
  const key = await deriveAesKey(identity.privateKeyJwk, peerPublicJwk);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(envelope));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as unknown as BufferSource }, key, plaintext);
  return {
    v: 1,
    id: envelope.id,
    senderId: envelope.senderId,
    recipientId: envelope.recipientId,
    senderPub: identity.publicKeyJwk,
    nonce: bufToB64(nonce),
    ciphertext: bufToB64(ciphertext),
    ts: Date.now(),
  };
}

export async function decryptEnvelope(
  encrypted: P2PEncryptedEnvelope,
  identity: P2PIdentity
): Promise<P2PEnvelope> {
  const key = await deriveAesKey(identity.privateKeyJwk, encrypted.senderPub);
  const nonce = b64ToBuf(encrypted.nonce);
  const ciphertext = b64ToBuf(encrypted.ciphertext);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: nonce as unknown as BufferSource },
    key,
    ciphertext as unknown as BufferSource
  );
  const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as P2PEnvelope;
  // Basic integrity checks
  if (parsed.id !== encrypted.id) throw new Error('Envelope id mismatch');
  if (parsed.senderId !== encrypted.senderId) throw new Error('Sender mismatch');
  if (parsed.recipientId !== encrypted.recipientId) throw new Error('Recipient mismatch');
  return parsed;
}

export function randomId(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b).map(x => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

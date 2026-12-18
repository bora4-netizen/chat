# Chattera Offline-to-Offline (P2P) Architecture (Preparation)

## Status
**Not complete / not claimed working.** This document and the added code prepare a safe foundation for native offline peer-to-peer messaging. The current PWA/web build **does not** perform nearby offline discovery or offline device-to-device transport.

## Why PWA-only cannot satisfy "both devices offline"
- **WebRTC DataChannel** needs signaling (SDP/ICE exchange). Without internet on both devices there is no normal signaling server; manual QR/SDP exchange is not a reliable product UX.
- **Web Bluetooth** is limited (not general peer chat, poor iOS support) and unsuitable for robust nearby messaging.
- **Wi‑Fi Direct / local sockets / mDNS** are not available to browser PWAs.
- Real nearby offline messaging requires native radios/APIs.

## Preserved existing system
- Frontend: React + TypeScript + Vite + Tailwind (unchanged runtime behavior).
- Backend: Node.js + Express + TypeScript + Socket.IO + MySQL.
- Auth: existing JWT.
- Existing online messaging, calls, PWA offline queue/sync, and data remain intact.

## Phase 1-2: Shared messaging core (implemented as interfaces/foundation)
Added `frontend/src/lib/p2p/`:
- `types.ts` — transport-independent message envelope, peer, connection state, delivery state, sync state.
- `transport.ts` — `MessagingTransport` interface and `TransportManager` skeleton.
- `onlineTransport.ts` — adapter placeholder that represents existing online Socket.IO/REST path (source of truth remains current app code).
- `nativeBridge.ts` — typed contract for a future native plugin (no fake implementation).
- `outbox.ts` — local P2P envelope persistence helpers (IndexedDB) for future native receive/send queue + server sync dedupe.

Design principle: UI/business logic should depend on envelope + transport interfaces, not on Socket.IO directly.

## Message envelope (prepared)
Required fields:
- `messageId` (UUID, sender-generated; idempotency key)
- `conversationId` / peer routing info
- `senderId`, `senderDeviceId`
- `type` (`text`/`image`/`file`/system)
- `body` / attachment metadata
- `createdAt` (ISO)
- `transport` (`online` | `p2p_native`)
- `delivery` state
- optional signature/encryption metadata

Dedupe rule: `messageId` is globally unique; server and clients ignore duplicates.

## Phase 3: Native mobile choice
### Recommended: **Capacitor** (over React Native rewrite)
**Why Capacitor fits Chattera:**
- Reuses existing React + Vite + Tailwind web app with minimal change.
- Keeps Node/Express/MySQL backend and existing web code.
- Supports iOS + Android native plugins for BLE/Wi‑Fi/local networking.
- Lower migration risk than rewriting UI in React Native.
- Easier long-term maintenance for this codebase.

**React Native** would be better only for a full native-first rewrite; it would require rebuilding screens/components and higher migration cost.

## Phase 4: P2P foundation (prepared)
- Envelope schema + UUID IDs: prepared.
- Device identity: interface prepared (`deviceId`, key metadata); real keys must be generated/stored by native secure storage.
- Secure key management: planned (native Keystore/Keychain). No secrets in QR/JWT.
- Local persistence: IndexedDB store added for P2P envelopes (separate from existing outbox).
- Duplicate prevention: `messageId` primary key + sync status.
- Sync with backend: planned via existing authenticated API using idempotent `clientId/messageId`.

## Phase 5: Native transport plan (to implement in native layer)

### Android
- Primary: **Google Nearby Connections API** (P2P_CLUSTER / point-to-point as appropriate).
- Fallbacks to evaluate: Wi‑Fi Direct / BLE (capability/OS dependent).
- Permissions: location/Bluetooth/Wi‑Fi permissions as required by Android version.

### iOS
- Primary: **Multipeer Connectivity** (nearby discovery over Bluetooth/Wi‑Fi).
- Permissions: Local Network / Bluetooth usage descriptions (as required).

### Native plugin contract (JS bridge)
The native layer must provide:
- `startDiscovery()`, `stopDiscovery()`
- `connect(peerId)`, `disconnect(peerId)`
- `sendEnvelope(envelope)`
- events: `peerFound`, `peerLost`, `connectionStateChanged`, `envelopeReceived`, `error`

## Phase 6: Integration flow (when native transport exists)
1. User opens Nearby mode (native app only).
2. Native discovers nearby Chattera peers.
3. Native establishes secure session (mutual auth + encryption).
4. Sender creates envelope with UUID and stores locally (`pending`).
5. Native sends envelope directly; receiver stores locally and ACKs.
6. UI shows `Nearby connected` / `Connecting` / `Disconnected` honestly.
7. When internet returns, unsynced envelopes sync to server (idempotent); server-synced messages merge into normal conversation history.

## Phase 7: Security requirements (must be real before release)
- Per-device keypair in secure storage (iOS Keychain / Android Keystore).
- Exchange/verify user public keys via authenticated server when online.
- Encrypt P2P payloads (libsodium/Noise or platform-native crypto).
- Sign envelopes or use authenticated encryption with sender identity binding.
- Prevent replay/duplication via `messageId` + timestamps/nonce cache.
- No secrets in QR codes.

## Configuration / permissions (future native app)
### iOS (Info.plist)
- `NSBluetoothAlwaysUsageDescription`
- `NSBluetoothPeripheralUsageDescription` (if needed)
- `NSLocalNetworkUsageDescription`
- `NSBonjourServices` (if used by chosen transport)

### Android (Manifest)
- Bluetooth/Wi‑Fi/Nearby permissions based on SDK level (e.g. `BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT`, `BLUETOOTH_ADVERTISE`, `NEARBY_WIFI_DEVICES`, location when required by OS).

## Testing plan (required before claiming complete)
Physical devices, airplane mode / no internet on both:
- Discovery works on Android-Android and iOS-iOS (and cross-platform if supported).
- Secure connection established.
- Text message send/receive both directions.
- Multiple messages, local history persists after restart.
- Reconnection works.
- After internet returns, messages sync to server once (no duplicates).
- Existing online Socket.IO messaging still works.

## Current limitation
The web/PWA in this repo does **not** provide real offline nearby discovery or transport. The added code is a safe foundation and interface contract only.
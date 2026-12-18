# Chattera Nearby / Offline-to-Offline P2P Messaging

## Status (honest)

This document describes the **compatibility investigation**, the **implemented foundation in this repo**, and the **native work required** for true offline-to-offline nearby messaging.

**No fake functionality is included.** The web/PWA layer only exposes transports that can actually run in a browser. Automatic nearby discovery and fully offline peer transport require a native shell (see below). Real two-device offline tests must be performed on physical devices before claiming end-to-end success.

## What "offline-to-offline" means here

Both devices have **no internet connection** (no mobile data, no reachable Chattera server). Messages must move directly device-to-device and be stored locally on both devices, then sync to the Chattera server when internet returns.

## Compatibility investigation (actual platform support)

| Technology | Can discover nearby peers with no internet? | Can carry data offline? | Browser/PWA support | Native support | Verdict for Chattera |
|---|---:|---:|---|---|---|
| **WebRTC DataChannel** | **No.** WebRTC needs signaling (SDP/ICE exchange). Without internet you must exchange signaling out-of-band (QR/manual copy) or via a local signaling channel. | Yes, once connected (LAN or ICE candidates that work locally). DTLS-encrypted. | Yes (Chrome/Edge/Firefox/Safari). DataChannel is widely supported. | Yes. | **Usable as a transport** only when signaling is exchanged manually (QR/copy-paste) or via a local native/helper channel. **Not automatic discovery.** |
| **Web Bluetooth (BLE)** | Limited. Can scan for peripherals (Chrome, user gesture) but **not** a general two-way peer mesh; peripheral/server mode is not exposed to web pages. | Limited/small payloads; not a reliable chat transport for files. | Chromium-based browsers on Android/desktop (partial). **Not supported on iOS Safari/WKWebView/PWAs.** | iOS CoreBluetooth / Android BLE support central+peripheral roles. | **Not suitable for PWA cross-platform offline chat.** Possible as a native-only auxiliary channel. |
| **Wi-Fi Direct** | Yes (OS-level). | Yes. | **No browser support.** | Android supports Wi-Fi Direct / Wi-Fi Aware. iOS does **not** expose Wi-Fi Direct; it uses MultipeerConnectivity/AWDL instead. | **Native-only.** |
| **Apple Multipeer Connectivity (MPC)** | Yes (nearby discovery over Bluetooth/Wi‑Fi). | Yes, offline. | **No browser support.** | iOS/macOS native only. | **Native-only (required for iPhone true offline nearby).** |
| **Android Nearby Connections** | Yes (BLE/Wi‑Fi/LAN). | Yes, offline. | **No browser support.** | Android native only. | **Native-only (required for Android true offline nearby).** |
| **Wi‑Fi Aware / NAN** | Yes. | Yes. | No browser support. | Android (hardware dependent). | Native-only, optional. |
| **mDNS/Bonjour local discovery from web page** | N/A | N/A | **No browser support.** | Native only. | Not usable from PWA. |
| **Local WebSocket server on-device** | Only if both peers can reach the same LAN and know address. | Yes on LAN. | Works if a local server exists, but a PWA cannot listen as a socket server. | Possible in native shell. | Helper/native-only. |

### Key conclusions (must-read)

1. **WebRTC cannot discover nearby devices without signaling.** A browser cannot magically find another phone with no server. SDP/ICE must be exchanged somehow.
2. **Browsers do not support Wi‑Fi Direct.** No PWA API exists for Wi‑Fi Direct.
3. **True offline-to-offline nearby discovery on iPhone requires a native app** using Apple Multipeer Connectivity (or an equivalent native transport). WKWebView/PWA cannot do it.
4. **True offline-to-offline nearby discovery on Android requires a native app** using Android Nearby Connections (or Wi‑Fi Direct/Wi‑Fi Aware). A regular PWA cannot do it.
5. **What a PWA can do today (real, not fake):** manual pairing via QR/copy-paste + WebRTC DataChannel (works when devices can reach each other on the same local network, or in some LAN cases; still requires out-of-band signaling exchange). This is implemented as a real transport but it is **not automatic nearby discovery**.
6. **What this repo implements:** a real P2P messaging layer (identity, E2E crypto, local store, dedupe, sync, UI) with a transport abstraction. The default web transport is manual WebRTC. A native bridge transport is defined so a Capacitor/native shell can plug in Multipeer/Nearby Connections without changing the chat/UI logic.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     React Chat UI                           │
│  (status: Online / Nearby connected / Offline / Connecting) │
└──────────────────────────┬──────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────┐
│                  P2P Messaging Layer                        │
│  - Peer identity (ECDH P-256)                               │
│  - E2E encryption (ECDH + HKDF + AES-GCM)                   │
│  - Signed/authenticated message envelope                    │
│  - Local IndexedDB store (p2p_peers, p2p_messages, outbox)  │
│  - Dedupe by message_id (UUID)                              │
│  - Sync-to-server when online                               │
└─────────────┬──────────────────────────────┬────────────────┘
              │                              │
┌─────────────▼──────────────┐   ┌───────────▼───────────────┐
│  WebRTC Manual Transport   │   │  Native Bridge Transport   │
│  (browser/PWA)             │   │  (Capacitor / native app)  │
│  - QR/copy-paste signaling │   │  - window.ChatteraNativeP2P│
│  - DataChannel DTLS        │   │  - iOS: MultipeerConnectivity│
│  - no auto discovery       │   │  - Android: Nearby Connections│
└────────────────────────────┘   └───────────────────────────┘
```

The normal Socket.IO internet messaging path is unchanged.

## Security model

- **Transport encryption:** WebRTC DataChannel uses DTLS. Native transports must use TLS/encrypted channels.
- **App-layer E2E encryption:** messages are encrypted with AES-256-GCM using a key derived from ECDH (P-256) + HKDF-SHA-256 per peer pair. This protects content even if signaling is copied manually.
- **Authentication / trust:** each device generates a persistent P2P identity key. The first pairing uses a Short Authentication String (SAS) / QR fingerprint that users verify (TOFU). The message envelope includes sender user id, sender public key id, timestamp, and an AES-GCM auth tag; peers reject messages from unknown/unpaired keys.
- **Server auth on sync:** when internet returns, synced messages are posted to the Chattera API using the normal JWT-authenticated endpoint and deduped by `client_id`/message id.
- **Local storage:** messages are stored in IndexedDB (web) / native encrypted storage (recommended for native). The web implementation stores encrypted envelopes + decrypted cache in IndexedDB (same origin sandbox). For production native apps, use OS keystore (Keychain/Keystore) for keys and encrypted DB.

## Message envelope (dedupe + sync)

```json
{
  "v": 1,
  "id": "uuid",
  "conversationId": "uuid-or-p2p-direct-<a>-<b>",
  "senderId": "chattera-user-id",
  "senderName": "...",
  "recipientId": "chattera-user-id",
  "type": "text|image|file",
  "body": "ciphertext-base64",
  "nonce": "base64",
  "ts": 1730000000000,
  "attachment": { "name": "...", "mime": "...", "size": 0, "dataB64": "..." }
}
```

- `id` is globally unique (UUID v4). It is used as the dedupe key locally and as `client_id` when syncing to server.
- Sync endpoint is idempotent on `(sender_id, client_id)`.

## Server sync

`POST /api/p2p/sync` (JWT required) accepts a batch of P2P-delivered messages. For each message:
- validates the sender is the authenticated user or a known paired peer in the conversation membership,
- inserts using existing message storage with `client_id = p2p message id`,
- relies on existing unique `(sender_id, client_id)` to prevent duplicates,
- returns per-item status.

This means a message delivered offline P2P is safe to re-sync from either device.

## Recommended native implementation (required for real offline-offline nearby)

### Option A (recommended): Capacitor shell + native P2P plugins

Keep the existing React web app. Wrap it in Capacitor for iOS/Android and add a native plugin `ChatteraNativeP2P` exposing:

```ts
window.ChatteraNativeP2P = {
  startDiscovery({ userId, displayName }),
  stopDiscovery(),
  connect(peerId),
  disconnect(peerId),
  send(peerId, payloadJson),
  on(event, handler), // peer_found, peer_lost, connected, disconnected, message, error
  getCapabilities(),
}
```

- **Android plugin:** Android Nearby Connections API (`Strategy.P2P_CLUSTER`), payloads for bytes/files. Requires Bluetooth/Wi‑Fi/location permissions per Android version.
- **iOS plugin:** MultipeerConnectivity (`MCNearbyServiceAdvertiser`/`MCNearbyServiceBrowser`, `MCSession`). Requires local network/Bluetooth permissions and entitlements.
- **Fallback:** keep WebRTC manual transport for desktop/web.

### Option B: React Native / fully native

Rebuild transport layer natively; reuse server API. Higher cost, not needed for this codebase.

## Files added/changed in this repo

- `docs/NEARBY_P2P.md` (this document)
- `frontend/src/lib/p2p/*` (P2P types, crypto, store, transports, manager)
- `frontend/src/components/NearbyPanel.tsx` (nearby UI)
- `frontend/src/pages/ChatPage.tsx` (status + entry point, minimal integration)
- `backend/src/routes/p2p.ts` (sync endpoint)
- `backend/src/index.ts` (mount route)

## Testing checklist (real devices required)

Do **not** mark as passed until performed on physical devices.

- [ ] Two Android devices, both airplane mode / no internet, Nearby Connections native build: discover, connect, send text, receive, restart app, history persists.
- [ ] Two iPhones, both no internet, MultipeerConnectivity native build: same.
- [ ] Android <-> iPhone: requires a common native transport (not MPC/NC cross-compatible) — use BLE/custom or an agreed protocol; document result.
- [ ] PWA/WebRTC manual mode (same LAN, no internet): exchange QR signaling, connect, send/receive text, confirm local persistence.
- [ ] Reconnect after app background/close.
- [ ] Re-enable internet: both devices sync to server; no duplicate messages (same message id).
- [ ] File transfer (small image) offline, then sync metadata/upload when online (native path).
- [ ] Security: wrong SAS/pairing code rejected; unpaired peer cannot decrypt.

## Known limitations of the web/PWA implementation

- No automatic nearby discovery (browser limitation).
- Manual QR/copy-paste signaling is required for WebRTC manual transport.
- WebRTC manual transport may fail on some restricted networks even without internet; native transports are the reliable solution.
- File transfer over manual WebRTC is limited by browser memory; chunking is implemented, but native is preferred for large files.
- IndexedDB is origin-sandboxed but not equivalent to OS-keystore-backed encrypted storage.

## Phase 2 implementation status (native shell)

### Implemented in this workspace

- **Capacitor integration (frontend):**
  - Added `@capacitor/core/cli/android/ios@6` (Capacitor 6, Node 22 compatible).
  - Added `frontend/capacitor.config.ts` (`com.bora.chattera`, `webDir: dist`).
  - Added Capacitor scripts in `frontend/package.json`.
  - Added native bootstrap `frontend/src/lib/p2p/nativeBootstrap.ts` which installs `window.ChatteraNativeP2P` when running in Capacitor native by proxying to the `ChatteraP2P` plugin.
  - Web/PWA build still works (`npm run build` passes).

- **Android (Nearby Connections) native plugin:**
  - `frontend/android/app/src/main/java/com/bora/chattera/ChatteraP2PPlugin.java`
  - `MainActivity` registers the plugin.
  - Uses Google Nearby Connections (`P2P_CLUSTER`, service id `com.bora.chattera.p2p`).
  - Implements: startAdvertising+startDiscovery, peer found/lost events, request/accept connection, BYTES payload send/receive, disconnect, permission checks.
  - Manifest permissions added for Bluetooth/Wi-Fi/location/NEARBY_WIFI_DEVICES (API-level scoped).
  - Dependency added: `com.google.android.gms:play-services-nearby:19.3.0`.

- **iOS (Multipeer Connectivity) native plugin:**
  - `frontend/ios/App/App/ChatteraP2PPlugin.swift` + `.m` bridge.
  - Uses `MCNearbyServiceAdvertiser`/`MCNearbyServiceBrowser`/`MCSession` (service type `bora-p2p`).
  - Implements: advertise/browse, invite/accept, send/receive bytes, connected/disconnected/message events.
  - Info.plist keys added: `NSLocalNetworkUsageDescription`, `NSBonjourServices` (`_bora-p2p._tcp/_udp`), `NSBluetoothAlwaysUsageDescription`.
  - **Project file note:** Swift files were added to disk and the pbxproj was patched, but this must be verified in Xcode on macOS (open `ios/App/App.xcworkspace` after `pod install`).

- **Existing P2P layer integration:**
  - Reused existing `window.ChatteraNativeP2P` contract, existing manager/store/crypto/sync API.
  - Manager now auto-starts native discovery when bridge is present.
  - Added explicit peer trust confirmation (fingerprint/safety-number) in UI; new keys are not auto-trusted.

### Actual build attempts

- Frontend web build: **PASS** (`npm run build`).
- Capacitor sync Android: **PASS** (`npx cap sync android`).
- Capacitor sync iOS: **PASS** (copy/sync ok; CocoaPods/xcodebuild not available on this Linux machine).
- Android native build (`./gradlew assembleDebug`): **FAILED in this environment** due to missing Android SDK.
  - Error: `SDK location not found. Define a valid SDK location with an ANDROID_HOME environment variable or by setting sdk.dir ... local.properties`.
  - Also required setting `JAVA_HOME` to JDK 21 (JDK 27 is too new for the generated Gradle wrapper 8.2.1).
- iOS native build: **NOT RUN** (no Xcode/xcodebuild on Linux).

### Blockers / missing prerequisites

- Android SDK + platform tools + accepted licenses (set `ANDROID_HOME` / `sdk.dir`).
- Google Play Services on test Android devices (Nearby Connections dependency).
- macOS + Xcode + CocoaPods for iOS build/signing.
- Apple signing team/provisioning profile for physical iPhone tests.
- Android signing config for release (debug build can use default debug keystore).

### Physical device testing (NOT performed)

No physical device tests were run. The following must be run before claiming completion:

- [ ] Android <-> Android, airplane mode on both (Wi-Fi/Bluetooth enabled as required by Nearby), discover/connect/send/receive/persist/restart/reconnect/sync.
- [ ] iPhone <-> iPhone, airplane mode on both (Bluetooth/Wi-Fi enabled), same flow.
- [ ] Android <-> iPhone: **not expected to work** with current transports (Nearby Connections is Android-only; Multipeer Connectivity is Apple-only). Cross-platform offline requires a shared transport (BLE GATT/custom or Wi-Fi Aware+compatible protocol) — not implemented.
- [ ] Permission prompts accepted/denied handling.
- [ ] Background/foreground reconnect.
- [ ] Post-reconnect server sync dedupe (same message id).

### Remaining work for production

- File/image transfer: implement chunked FILE/STREAM payloads (Nearby bytes limit is 32KB; Multipeer needs stream/resource APIs), progress UI, integrity check, server attachment sync.
- Stronger identity verification: show full safety number (fingerprint of both keys), QR verification, block untrusted send/receive by policy.
- Key storage: move P2P private key to Android Keystore / iOS Keychain (currently WebView localStorage).
- Connection recovery / retry policies and background handling.
- Cross-platform Android<->iOS offline transport (if required) via a common native protocol.
- Native automated tests + real-device QA.

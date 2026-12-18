import Foundation
import Capacitor
import MultipeerConnectivity

@objc(ChatteraP2PPlugin)
public class ChatteraP2PPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ChatteraP2PPlugin"
    public let jsName = "ChatteraP2P"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "startDiscovery", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopDiscovery", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "connect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disconnect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "send", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getCapabilities", returnType: CAPPluginReturnPromise)
    ]

    private let serviceType = "bora-p2p" // must be 1-15 chars, lowercase/number/hyphen
    private var peerID: MCPeerID?
    private var session: MCSession?
    private var advertiser: MCNearbyServiceAdvertiser?
    private var browser: MCNearbyServiceBrowser?
    private var discoveredPeers: [String: MCPeerID] = [:] // peerId(displayName hash) -> MCPeerID
    private var endpointNames: [String: String] = [:]

    @objc func getCapabilities(_ call: CAPPluginCall) {
        call.resolve([
            "autoDiscovery": true,
            "offline": true,
            "platforms": "iOS Multipeer Connectivity (native)",
            "note": "Uses Bluetooth/Wi-Fi for nearby offline messaging. Requires Local Network and Bluetooth permissions."
        ])
    }

    @objc func startDiscovery(_ call: CAPPluginCall) {
        let userId = call.getString("userId") ?? ""
        let displayName = call.getString("displayName") ?? "Chattera User"
        let safeName = String(displayName.prefix(40))

        DispatchQueue.main.async {
            self.peerID = MCPeerID(displayName: safeName)
            self.session = MCSession(peer: self.peerID!, securityIdentity: nil, encryptionPreference: .required)
            self.session?.delegate = self

            self.advertiser = MCNearbyServiceAdvertiser(peer: self.peerID!, discoveryInfo: ["userId": userId], serviceType: self.serviceType)
            self.advertiser?.delegate = self
            self.advertiser?.startAdvertisingPeer()

            self.browser = MCNearbyServiceBrowser(peer: self.peerID!, serviceType: self.serviceType)
            self.browser?.delegate = self
            self.browser?.startBrowsingForPeers()

            call.resolve(["ok": true])
        }
    }

    @objc func stopDiscovery(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.advertiser?.stopAdvertisingPeer()
            self.browser?.stopBrowsingForPeers()
            self.session?.disconnect()
            self.advertiser = nil
            self.browser = nil
            self.session = nil
            self.discoveredPeers.removeAll()
            self.endpointNames.removeAll()
            call.resolve()
        }
    }

    @objc func connect(_ call: CAPPluginCall) {
        guard let peerKey = call.getString("peerId"), let target = discoveredPeers[peerKey], let browser = browser, let session = session else {
            call.reject("Peer not found or discovery not started")
            return
        }
        browser.invitePeer(target, to: session, withContext: nil, timeout: 20)
        call.resolve()
    }

    @objc func disconnect(_ call: CAPPluginCall) {
        // MultipeerConnectivity session is shared; disconnecting one peer is limited.
        // We disconnect the whole session for simplicity and let manager reconnect as needed.
        guard let peerKey = call.getString("peerId") else {
            call.reject("peerId required")
            return
        }
        // If we only have one peer, disconnect session.
        if session?.connectedPeers.count ?? 0 <= 1 {
            session?.disconnect()
        }
        notifyListeners("disconnected", data: ["peerId": peerKey])
        call.resolve()
    }

    @objc func send(_ call: CAPPluginCall) {
        guard let peerKey = call.getString("peerId"), let dataStr = call.getString("data"), let session = session else {
            call.reject("peerId and data are required")
            return
        }
        guard let target = discoveredPeers[peerKey] else {
            call.reject("Peer not found")
            return
        }
        do {
            let data = Data(dataStr.utf8)
            try session.send(data, toPeers: [target], with: .reliable)
            call.resolve()
        } catch {
            call.reject("Send failed: \(error.localizedDescription)")
        }
    }

    private func peerKey(for peer: MCPeerID) -> String {
        // Stable within session; use displayName + hash
        return "\(peer.displayName)#\(abs(peer.hash))"
    }
}

extension ChatteraP2PPlugin: MCNearbyServiceAdvertiserDelegate {
    public func advertiser(_ advertiser: MCNearbyServiceAdvertiser, didReceiveInvitationFromPeer peerID: MCPeerID, withContext context: Data?, invitationHandler: @escaping (Bool, MCSession?) -> Void) {
        let key = peerKey(for: peerID)
        discoveredPeers[key] = peerID
        endpointNames[key] = peerID.displayName
        notifyListeners("peer_found", data: ["peerId": key, "displayName": peerID.displayName, "transport": "native"])
        // Auto-accept at transport level; app-layer E2E handshake + fingerprint confirmation protects identity.
        invitationHandler(true, self.session)
    }

    public func advertiser(_ advertiser: MCNearbyServiceAdvertiser, didNotStartAdvertisingPeer error: Error) {
        notifyListeners("error", data: ["message": "Advertise failed: \(error.localizedDescription)"])
    }
}

extension ChatteraP2PPlugin: MCNearbyServiceBrowserDelegate {
    public func browser(_ browser: MCNearbyServiceBrowser, foundPeer peerID: MCPeerID, withDiscoveryInfo info: [String : String]?) {
        let key = peerKey(for: peerID)
        discoveredPeers[key] = peerID
        endpointNames[key] = peerID.displayName
        notifyListeners("peer_found", data: [
            "peerId": key,
            "displayName": peerID.displayName,
            "userId": info?["userId"] ?? "",
            "transport": "native"
        ])
    }

    public func browser(_ browser: MCNearbyServiceBrowser, lostPeer peerID: MCPeerID) {
        let key = peerKey(for: peerID)
        notifyListeners("peer_lost", data: ["peerId": key])
    }

    public func browser(_ browser: MCNearbyServiceBrowser, didNotStartBrowsingForPeers error: Error) {
        notifyListeners("error", data: ["message": "Browse failed: \(error.localizedDescription)"])
    }
}

extension ChatteraP2PPlugin: MCSessionDelegate {
    public func session(_ session: MCSession, peer peerID: MCPeerID, didChange state: MCSessionState) {
        let key = peerKey(for: peerID)
        DispatchQueue.main.async {
            switch state {
            case .connected:
                self.discoveredPeers[key] = peerID
                self.notifyListeners("connected", data: ["peerId": key])
            case .connecting:
                // connecting state is surfaced via UI as pending
                break
            case .notConnected:
                self.notifyListeners("disconnected", data: ["peerId": key])
            @unknown default:
                break
            }
        }
    }

    public func session(_ session: MCSession, didReceive data: Data, fromPeer peerID: MCPeerID) {
        let key = peerKey(for: peerID)
        let str = String(data: data, encoding: .utf8) ?? ""
        notifyListeners("message", data: ["peerId": key, "data": str])
    }

    public func session(_ session: MCSession, didReceive stream: InputStream, withName streamName: String, fromPeer peerID: MCPeerID) {
        // Future: file/stream transfer
    }

    public func session(_ session: MCSession, didStartReceivingResourceWithName resourceName: String, fromPeer peerID: MCPeerID, with progress: Progress) {
        // Future: file transfer
    }

    public func session(_ session: MCSession, didFinishReceivingResourceWithName resourceName: String, fromPeer peerID: MCPeerID, at localURL: URL?, withError error: Error?) {
        // Future: file transfer
    }
}

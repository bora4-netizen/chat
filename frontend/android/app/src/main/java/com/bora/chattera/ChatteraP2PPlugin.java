package com.bora.chattera;

import android.Manifest;
import android.os.Build;
import android.util.Log;

import androidx.annotation.NonNull;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.nearby.Nearby;
import com.google.android.gms.nearby.connection.AdvertisingOptions;
import com.google.android.gms.nearby.connection.ConnectionInfo;
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback;
import com.google.android.gms.nearby.connection.ConnectionResolution;
import com.google.android.gms.nearby.connection.ConnectionsClient;
import com.google.android.gms.nearby.connection.ConnectionsStatusCodes;
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo;
import com.google.android.gms.nearby.connection.DiscoveryOptions;
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback;
import com.google.android.gms.nearby.connection.Payload;
import com.google.android.gms.nearby.connection.PayloadCallback;
import com.google.android.gms.nearby.connection.PayloadTransferUpdate;
import com.google.android.gms.nearby.connection.Strategy;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

@CapacitorPlugin(
    name = "ChatteraP2P",
    permissions = {
        @Permission(strings = { Manifest.permission.ACCESS_FINE_LOCATION }, alias = "location"),
        @Permission(strings = { Manifest.permission.BLUETOOTH_SCAN }, alias = "bluetoothScan"),
        @Permission(strings = { Manifest.permission.BLUETOOTH_ADVERTISE }, alias = "bluetoothAdvertise"),
        @Permission(strings = { Manifest.permission.BLUETOOTH_CONNECT }, alias = "bluetoothConnect"),
        @Permission(strings = { Manifest.permission.NEARBY_WIFI_DEVICES }, alias = "nearbyWifi")
    }
)
public class ChatteraP2PPlugin extends Plugin {
    private static final String TAG = "ChatteraP2P";
    private static final String SERVICE_ID = "com.bora.chattera.p2p";
    private static final Strategy STRATEGY = Strategy.P2P_CLUSTER;

    private ConnectionsClient connectionsClient;
    private String localEndpointName = "Chattera";
    private String localUserId = "";
    private String localDisplayName = "Chattera User";

    // endpointId -> peerId (we use endpointId as peerId for transport)
    private final Map<String, String> endpointToPeer = new HashMap<>();
    private final Map<String, String> peerToEndpoint = new HashMap<>();
    private final Map<String, String> endpointNames = new HashMap<>();
    private final Map<String, String> pendingConnections = new HashMap<>(); // endpointId -> direction

    private ConnectionsClient client() {
        if (connectionsClient == null) {
            connectionsClient = Nearby.getConnectionsClient(getContext());
        }
        return connectionsClient;
    }

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("autoDiscovery", true);
        ret.put("offline", true);
        ret.put("platforms", "Android Nearby Connections (native)");
        ret.put("note", "Uses Bluetooth/Wi-Fi for nearby offline messaging. Requires runtime permissions.");
        call.resolve(ret);
    }

    @PluginMethod
    public void startDiscovery(PluginCall call) {
        localUserId = call.getString("userId", "");
        localDisplayName = call.getString("displayName", "Chattera User");
        // Endpoint name is limited; keep it short but identifiable.
        String safeName = localDisplayName == null ? "Chattera" : localDisplayName.replaceAll("[^a-zA-Z0-9 _-]", "");
        if (safeName.length() > 20) safeName = safeName.substring(0, 20);
        localEndpointName = safeName.isEmpty() ? "Chattera" : safeName;

        if (!hasRequiredPermissions()) {
            requestAllPermissions(call, "onPermissionsForDiscovery");
            return;
        }
        doStartDiscovery(call);
    }

    @PermissionCallback
    private void onPermissionsForDiscovery(PluginCall call) {
        if (!hasRequiredPermissions()) {
            call.reject("Nearby permissions are required for offline discovery.");
            return;
        }
        doStartDiscovery(call);
    }

    private boolean hasRequiredPermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // Android 13+
            return getPermissionState("bluetoothScan") == PermissionState.GRANTED
                && getPermissionState("bluetoothAdvertise") == PermissionState.GRANTED
                && getPermissionState("bluetoothConnect") == PermissionState.GRANTED
                && getPermissionState("nearbyWifi") == PermissionState.GRANTED;
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // Android 12
            return getPermissionState("bluetoothScan") == PermissionState.GRANTED
                && getPermissionState("bluetoothAdvertise") == PermissionState.GRANTED
                && getPermissionState("bluetoothConnect") == PermissionState.GRANTED
                && getPermissionState("location") == PermissionState.GRANTED;
        } else {
            // Android 11 and below
            return getPermissionState("location") == PermissionState.GRANTED;
        }
    }

    private void doStartDiscovery(PluginCall call) {
        // Start advertising
        AdvertisingOptions advertisingOptions = new AdvertisingOptions.Builder().setStrategy(STRATEGY).build();
        client().startAdvertising(localEndpointName, SERVICE_ID, connectionLifecycleCallback, advertisingOptions)
            .addOnSuccessListener(unused -> {
                Log.i(TAG, "Advertising started");
                // Start discovery
                DiscoveryOptions discoveryOptions = new DiscoveryOptions.Builder().setStrategy(STRATEGY).build();
                client().startDiscovery(SERVICE_ID, endpointDiscoveryCallback, discoveryOptions)
                    .addOnSuccessListener(unused2 -> {
                        Log.i(TAG, "Discovery started");
                        JSObject ret = new JSObject();
                        ret.put("ok", true);
                        call.resolve(ret);
                    })
                    .addOnFailureListener(e -> {
                        Log.e(TAG, "Discovery failed", e);
                        emitError(null, "Discovery failed: " + e.getMessage());
                        call.reject("Discovery failed: " + e.getMessage());
                    });
            })
            .addOnFailureListener(e -> {
                Log.e(TAG, "Advertising failed", e);
                emitError(null, "Advertising failed: " + e.getMessage());
                call.reject("Advertising failed: " + e.getMessage());
            });
    }

    @PluginMethod
    public void stopDiscovery(PluginCall call) {
        try { client().stopAdvertising(); } catch (Exception ignored) {}
        try { client().stopDiscovery(); } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String peerId = call.getString("peerId");
        if (peerId == null || peerId.isEmpty()) {
            call.reject("peerId is required");
            return;
        }
        String endpointId = peerToEndpoint.get(peerId);
        if (endpointId == null) {
            // maybe peerId is the endpointId itself
            endpointId = peerId;
        }
        pendingConnections.put(endpointId, "outgoing");
        final String eid = endpointId;
        client().requestConnection(localEndpointName, eid, connectionLifecycleCallback)
            .addOnSuccessListener(unused -> {
                Log.i(TAG, "Connection requested to " + eid);
                call.resolve();
            })
            .addOnFailureListener(e -> {
                pendingConnections.remove(eid);
                Log.e(TAG, "Connection request failed", e);
                call.reject("Connection request failed: " + e.getMessage());
            });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        String peerId = call.getString("peerId");
        if (peerId == null) { call.reject("peerId is required"); return; }
        String endpointId = peerToEndpoint.get(peerId);
        if (endpointId == null) endpointId = peerId;
        try { client().disconnectFromEndpoint(endpointId); } catch (Exception ignored) {}
        cleanupEndpoint(endpointId);
        JSObject ev = new JSObject();
        ev.put("peerId", peerId);
        notifyListeners("disconnected", ev);
        call.resolve();
    }

    @PluginMethod
    public void send(PluginCall call) {
        String peerId = call.getString("peerId");
        String data = call.getString("data");
        if (peerId == null || data == null) {
            call.reject("peerId and data are required");
            return;
        }
        String endpointId = peerToEndpoint.get(peerId);
        if (endpointId == null) endpointId = peerId;
        try {
            Payload payload = Payload.fromBytes(data.getBytes(StandardCharsets.UTF_8));
            client().sendPayload(endpointId, payload)
                .addOnSuccessListener(unused -> call.resolve())
                .addOnFailureListener(e -> call.reject("Send failed: " + e.getMessage()));
        } catch (Exception e) {
            call.reject("Send failed: " + e.getMessage());
        }
    }

    private final EndpointDiscoveryCallback endpointDiscoveryCallback = new EndpointDiscoveryCallback() {
        @Override
        public void onEndpointFound(@NonNull String endpointId, @NonNull DiscoveredEndpointInfo info) {
            Log.i(TAG, "Endpoint found: " + endpointId + " name=" + info.getEndpointName());
            String peerId = endpointId; // use endpointId as stable transport id within session
            endpointToPeer.put(endpointId, peerId);
            peerToEndpoint.put(peerId, endpointId);
            endpointNames.put(endpointId, info.getEndpointName());

            JSObject ev = new JSObject();
            ev.put("peerId", peerId);
            ev.put("displayName", info.getEndpointName());
            ev.put("transport", "native");
            notifyListeners("peer_found", ev);
        }

        @Override
        public void onEndpointLost(@NonNull String endpointId) {
            Log.i(TAG, "Endpoint lost: " + endpointId);
            String peerId = endpointToPeer.get(endpointId);
            JSObject ev = new JSObject();
            ev.put("peerId", peerId != null ? peerId : endpointId);
            notifyListeners("peer_lost", ev);
            // don't cleanup mapping immediately; connection may still be alive
        }
    };

    private final ConnectionLifecycleCallback connectionLifecycleCallback = new ConnectionLifecycleCallback() {
        @Override
        public void onConnectionInitiated(@NonNull String endpointId, @NonNull ConnectionInfo connectionInfo) {
            Log.i(TAG, "Connection initiated: " + endpointId + " name=" + connectionInfo.getEndpointName());
            endpointNames.put(endpointId, connectionInfo.getEndpointName());
            endpointToPeer.put(endpointId, endpointId);
            peerToEndpoint.put(endpointId, endpointId);

            // Auto-accept. App-layer E2E encryption + identity handshake + fingerprint
            // verification in the web layer protects against impersonation.
            client().acceptConnection(endpointId, payloadCallback);

            // Emit peer_found in case discovery didn't report it (incoming connection).
            JSObject found = new JSObject();
            found.put("peerId", endpointId);
            found.put("displayName", connectionInfo.getEndpointName());
            found.put("transport", "native");
            notifyListeners("peer_found", found);
        }

        @Override
        public void onConnectionResult(@NonNull String endpointId, @NonNull ConnectionResolution result) {
            pendingConnections.remove(endpointId);
            if (result.getStatus().getStatusCode() == ConnectionsStatusCodes.STATUS_OK) {
                Log.i(TAG, "Connected: " + endpointId);
                JSObject ev = new JSObject();
                ev.put("peerId", endpointId);
                notifyListeners("connected", ev);
            } else {
                Log.w(TAG, "Connection failed: " + endpointId + " code=" + result.getStatus().getStatusCode());
                emitError(endpointId, "Connection failed (code " + result.getStatus().getStatusCode() + ")");
                JSObject ev = new JSObject();
                ev.put("peerId", endpointId);
                notifyListeners("disconnected", ev);
            }
        }

        @Override
        public void onDisconnected(@NonNull String endpointId) {
            Log.i(TAG, "Disconnected: " + endpointId);
            JSObject ev = new JSObject();
            ev.put("peerId", endpointId);
            notifyListeners("disconnected", ev);
            cleanupEndpoint(endpointId);
        }
    };

    private final PayloadCallback payloadCallback = new PayloadCallback() {
        @Override
        public void onPayloadReceived(@NonNull String endpointId, @NonNull Payload payload) {
            if (payload.getType() == Payload.Type.BYTES && payload.asBytes() != null) {
                String data = new String(payload.asBytes(), StandardCharsets.UTF_8);
                JSObject ev = new JSObject();
                ev.put("peerId", endpointId);
                ev.put("data", data);
                notifyListeners("message", ev);
            } else {
                // FILE/STREAM payloads: future file-transfer support.
                Log.i(TAG, "Received non-bytes payload type=" + payload.getType() + " (file transfer not yet wired)");
            }
        }

        @Override
        public void onPayloadTransferUpdate(@NonNull String endpointId, @NonNull PayloadTransferUpdate update) {
            // For bytes payloads this is immediate. For file/stream we'll use this for progress.
        }
    };

    private void cleanupEndpoint(String endpointId) {
        endpointToPeer.remove(endpointId);
        peerToEndpoint.remove(endpointId);
        endpointNames.remove(endpointId);
        pendingConnections.remove(endpointId);
    }

    private void emitError(String peerId, String message) {
        JSObject ev = new JSObject();
        if (peerId != null) ev.put("peerId", peerId);
        ev.put("message", message);
        notifyListeners("error", ev);
    }
}

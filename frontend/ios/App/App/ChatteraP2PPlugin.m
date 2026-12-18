#import <Foundation/Foundation.h>
#import <Capacitor/Capacitor.h>

CAP_PLUGIN(ChatteraP2PPlugin, "ChatteraP2P",
    CAP_PLUGIN_METHOD(startDiscovery, CAPPluginReturnPromise);
    CAP_PLUGIN_METHOD(stopDiscovery, CAPPluginReturnPromise);
    CAP_PLUGIN_METHOD(connect, CAPPluginReturnPromise);
    CAP_PLUGIN_METHOD(disconnect, CAPPluginReturnPromise);
    CAP_PLUGIN_METHOD(send, CAPPluginReturnPromise);
    CAP_PLUGIN_METHOD(getCapabilities, CAPPluginReturnPromise);
)

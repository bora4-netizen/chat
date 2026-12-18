package com.bora.chattera;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ChatteraP2PPlugin.class);
        super.onCreate(savedInstanceState);
    }
}

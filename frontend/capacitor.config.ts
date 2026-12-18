import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.bora.chattera',
  appName: 'Chattera',
  webDir: 'dist',
  server: {
    // For local dev with live reload, set CAPACITOR_SERVER_URL and uncomment:
    // url: process.env.CAPACITOR_SERVER_URL,
    // cleartext: true,
    androidScheme: 'https',
  },
  plugins: {
    // Native P2P plugin is exposed via window.ChatteraNativeP2P by platform code.
  },
};

export default config;

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  // Avoid caching headaches during Vite dev; PWA still works in production/preview builds.
  if (import.meta.env.DEV) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      // Check for updates periodically when online
      setInterval(() => { if (navigator.onLine) reg.update().catch(() => {}); }, 60 * 60 * 1000);
      console.log('[PWA] Service worker registered:', reg.scope);
    } catch (err) {
      console.warn('[PWA] Service worker registration failed:', err);
    }
  });
}

export function isOnline() {
  return typeof navigator !== 'undefined' ? navigator.onLine : true;
}

export function onNetworkChange(handler: (online: boolean) => void) {
  const on = () => handler(true);
  const off = () => handler(false);
  window.addEventListener('online', on);
  window.addEventListener('offline', off);
  return () => {
    window.removeEventListener('online', on);
    window.removeEventListener('offline', off);
  };
}

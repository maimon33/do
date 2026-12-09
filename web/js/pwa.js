// PWA glue: service worker + update prompt, install prompt (Android/desktop), iOS hint, online state.
let deferredPrompt = null;
const subs = new Set();
const emit = () => subs.forEach((f) => f(pwaState()));

export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const pwaState = () => ({ installed: isStandalone(), canPrompt: !!deferredPrompt, iosHint: isIos() && !isStandalone(), online: navigator.onLine });
export const onPwaChange = (f) => (subs.add(f), () => subs.delete(f));

export async function promptInstall() {
  if (!deferredPrompt) return false;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  emit();
  return outcome === 'accepted';
}

export function initPwa({ onUpdate } = {}) {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; emit(); });
  addEventListener('appinstalled', () => { deferredPrompt = null; emit(); });
  addEventListener('online', emit);
  addEventListener('offline', emit);
  if (!('serviceWorker' in navigator)) return;
  if (!(location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) return;
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).then((reg) => {
    const watch = (w) => w?.addEventListener('statechange', () => {
      if (w.state === 'installed' && navigator.serviceWorker.controller) onUpdate?.(() => w.postMessage('skipWaiting'));
    });
    watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));
    setInterval(() => reg.update().catch(() => {}), 60 * 60e3);
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
}

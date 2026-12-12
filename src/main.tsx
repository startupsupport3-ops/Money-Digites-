import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initGlobalPWAListeners } from './hooks/usePWAInstall';

initGlobalPWAListeners();

// Recover automatically once if a newly deployed build invalidated an in-memory chunk hash
const CHUNK_RELOAD_KEY = 'kutumba_chunk_reload_at';
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
    if (navigator.onLine && Date.now() - last > 15_000) {
      sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
      window.location.reload();
    }
  } catch {
    // Ignore storage restriction
  }
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  let activeRegistration: ServiceWorkerRegistration | null = null;
  let lastUpdateCheckAt = 0;

  const checkForSwUpdate = (reg: ServiceWorkerRegistration | null) => {
    if (!reg || !navigator.onLine) return;
    const now = Date.now();
    if (now - lastUpdateCheckAt < 5 * 60 * 1000) return;
    lastUpdateCheckAt = now;
    reg.update().catch(() => {});
  };

  // Remove any legacy dev service worker before registering /sw.js
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      for (const reg of registrations) {
        const scriptUrl =
          reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
        if (scriptUrl.includes('dev-sw.js')) {
          reg.unregister().catch(() => {});
        }
      }
    })
    .catch(() => {});

  // Register immediately (do not wait for window.load) so first-visit Chrome Android
  // controller activation and beforeinstallprompt readiness happen without delay.
  navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .then((registration) => {
      activeRegistration = registration;
      lastUpdateCheckAt = Date.now();
      registration.update().catch(() => {});

      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            // Ensure waiting worker activates immediately if not already skipping wait
            if (registration.waiting) {
              registration.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
          }
        });
      });
    })
    .catch((err) => {
      console.warn('Service worker registration notice:', err);
    });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkForSwUpdate(activeRegistration);
    }
  });
}

createRoot(document.getElementById('root')!).render(<App />);

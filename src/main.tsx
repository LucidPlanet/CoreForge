import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const PRELOAD_RELOAD_KEY = 'cf_preload_reloaded';

// If an installed PWA updates its service worker in the background and purges
// an old lazy-loaded chunk (e.g. PlayView), reload once to fetch the fresh app.
window.addEventListener('vite:preloadError', (event) => {
  if (!navigator.onLine) return;
  event.preventDefault();
  try {
    if (!window.sessionStorage.getItem(PRELOAD_RELOAD_KEY)) {
      window.sessionStorage.setItem(PRELOAD_RELOAD_KEY, '1');
      window.location.reload();
    }
  } catch {
    window.location.reload();
  }
});

// registerType: 'autoUpdate' activates updated service workers in the background
// without forcibly reloading and interrupting active matches.
registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;

    const MIN_UPDATE_CHECK_MS = 10 * 60 * 1000;
    let lastCheckAt = Date.now();

    const checkForUpdates = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastCheckAt < MIN_UPDATE_CHECK_MS) return;
      lastCheckAt = now;
      void registration.update().catch(() => {
        // Ignore transient offline errors or HTTP 429 rate-limits during background checks.
      });
    };

    window.setInterval(checkForUpdates, 60 * 60 * 1000);
    document.addEventListener('visibilitychange', checkForUpdates);
    window.addEventListener('online', checkForUpdates);
  },
});

try {
  window.sessionStorage.removeItem(PRELOAD_RELOAD_KEY);
} catch {
  // ignore storage restriction
}

createRoot(document.getElementById('root')!).render(<App />);

import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  matchPrecache,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';

interface PrecacheEntryLike {
  url: string;
  revision?: string | null;
  integrity?: string;
}

declare const self: typeof globalThis & {
  __WB_MANIFEST: Array<PrecacheEntryLike | string>;
  skipWaiting: () => Promise<void>;
  addEventListener: (type: string, listener: (event: any) => void) => void;
};

// Activate new service worker immediately and take control of open clients
self.skipWaiting();
clientsClaim();

self.addEventListener('message', (event: any) => {
  if (event?.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Precache static app shell and icon assets, excluding dynamic manifest.webmanifest
const rawManifest = self.__WB_MANIFEST;
const precacheEntries = (Array.isArray(rawManifest) ? rawManifest : []).filter((entry) => {
  const url = typeof entry === 'string' ? entry : entry.url;
  return !url.endsWith('manifest.webmanifest');
});

cleanupOutdatedCaches();

// Register NavigationRoute BEFORE precacheAndRoute so `/` and SPA navigations
// always try fresh network HTML first (picking up newly deployed builds & manifest)
// instead of being intercepted cache-first by PrecacheRoute's directoryIndex.
registerRoute(
  new NavigationRoute(
    new NetworkFirst({
      cacheName: 'app-shell-nav',
      networkTimeoutSeconds: 5,
      plugins: [
        {
          fetchDidSucceed: async ({ response }) => {
            if (!response || response.status >= 500) {
              throw new Error(`Transient navigation status: ${response?.status ?? 'none'}`);
            }
            return response;
          },
          cacheWillUpdate: async ({ response }) =>
            response && response.status === 200 ? response : null,
          handlerDidError: async () =>
            (await matchPrecache('/index.html')) ||
            (await matchPrecache('index.html')) ||
            Response.error(),
        },
      ],
    }),
    {
      denylist: [/^\/api\//, /^\/__\//, /^\/assets\//, /^\/sw\.js$/, /^\/manifest\.webmanifest$/],
    }
  )
);

precacheAndRoute(precacheEntries);

// Always try network first for dynamic branding manifest, with cached offline fallback
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname === '/manifest.webmanifest',
  new NetworkFirst({
    cacheName: 'manifest-cache',
    networkTimeoutSeconds: 3,
    plugins: [
      {
        fetchDidSucceed: async ({ response }) => {
          if (!response || response.status >= 500) {
            throw new Error(`Transient manifest status: ${response?.status ?? 'none'}`);
          }
          return response;
        },
      },
      new ExpirationPlugin({
        maxEntries: 5,
        maxAgeSeconds: 60 * 60 * 24 * 7,
      }),
    ],
  }),
  'GET'
);

// Cache uploaded public branding logos and notification sound MP3s with background revalidation
registerRoute(
  ({ url }) =>
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/api/uploads/branding/') ||
      url.pathname.startsWith('/api/uploads/sounds/')),
  new StaleWhileRevalidate({
    cacheName: 'branding-uploads-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 35,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
    ],
  }),
  'GET'
);

// Ensure header brand logo and official icon assets always stay cached in installed PWA
registerRoute(
  ({ url }) =>
    url.origin === self.location.origin &&
    (url.pathname === '/pwa-192x192.png' ||
      url.pathname === '/pwa-512x512.png' ||
      url.pathname === '/tm-cashbook-logo.png' ||
      url.pathname === '/apple-touch-icon.png' ||
      url.pathname === '/favicon.ico'),
  new StaleWhileRevalidate({
    cacheName: 'tm-brand-assets-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 15,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
    ],
  }),
  'GET'
);

// Never cache Firebase Auth helper endpoints (/__/auth/*, /__/firebase/*)
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.startsWith('/__/'),
  new NetworkOnly(),
  'GET'
);

// All other API endpoints stay network-only so financial data & auth never serve stale responses
registerRoute(
  ({ url }) =>
    url.origin === self.location.origin &&
    url.pathname.startsWith('/api/') &&
    !url.pathname.startsWith('/api/uploads/branding/') &&
    !url.pathname.startsWith('/api/uploads/sounds/'),
  new NetworkOnly(),
  'GET'
);

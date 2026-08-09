/**
 * sw.js — Spider-Sense Service Worker
 *
 * Dual responsibility:
 *   1. Cache-first app-shell caching (offline PWA support)
 *   2. Firebase Cloud Messaging background notification handler
 *
 * Firebase Messaging uses the compat SDK (importScripts) because ES Modules
 * are not yet universally supported inside Service Workers.
 *
 * ⚠️  IMPORTANT: The Firebase config below MUST exactly match the config in
 *     src/firebase-config.js. The SW runs in a separate context and cannot
 *     import from the main app's modules.
 *
 * ┌──────────────────────────────────────────────────────────────┐
 * │  PASTE YOUR FIREBASE CONFIG IN THE SECTION MARKED BELOW     │
 * └──────────────────────────────────────────────────────────────┘
 */

/* ── 1. Load Firebase Compat SDK via importScripts ── */
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

/* ── 2. Firebase config — MUST MATCH src/firebase-config.js ─────────────────
        Replace ALL placeholder values with your actual credentials.          */
const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyBuaVKFmO_XEZ12q8Ro2kdiQ7FkecQiYcA",
  authDomain:        "slinger-buddy.firebaseapp.com",
  projectId:         "slinger-buddy",
  storageBucket:     "slinger-buddy.firebasestorage.app",
  messagingSenderId: "219750102323",
  appId:             "1:219750102323:web:7e6353ab48422521d7fa46",
  measurementId:     "G-Y00BTC0SSS",
};
/* ─────────────────────────────────────────────────────────────────────────── */

firebase.initializeApp(FIREBASE_CONFIG);
const messaging = firebase.messaging();

/* ── 3. App Shell Cache ── */
const CACHE_NAME   = 'thwip-v39';
const ASSETS_CACHE = [
  './',
  './index.html',
  './manifest.json',
  './src/style.css',
  './src/app.js',
  './src/onboarding.js',
  './src/dashboard.js',
  './src/sprite.js',
  './src/notifications.js',
  './src/xlsx-parser.js',
  './src/firebase-config.js',
  './src/sound.js',
  './sound assets/navigation.mp3',
  './sound assets/step1.wav',
  './sound assets/step2.wav',
  './sound assets/step3.wav',
  './sound assets/step4.wav',
  './sound assets/step5.wav',
  './sound assets/step6.wav',
  './upside_down.svg',
  './upside_down.png',
  './swing 1.svg',
  './swing 1.png',
  './swing2.svg',
  './swing2.png',
  './crouch.svg',
  './crouch.png',
  'https://fonts.googleapis.com/css2?family=Bangers&family=Comic+Neue:ital,wght@0,400;0,700;1,400&display=swap',
  'https://cdn.sheetjs.com/xlsx-0.20.2/package/dist/xlsx.full.min.js',
];

/* ── 4. SW Lifecycle ── */

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(ASSETS_CACHE).catch((err) => {
        // Don't fail install if individual assets are missing (e.g. CDN offline)
        console.warn('[SW] Partial cache failure during install:', err);
      })
    )
  );
  self.skipWaiting(); // Activate immediately without waiting for old clients
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    // Delete all old cache versions
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim(); // Take control of all open tabs immediately
});

/* ── 5. Cache-first Fetch Strategy ── */
self.addEventListener('fetch', (event) => {
  // Only handle GET — FCM uses POST internally
  if (event.request.method !== 'GET') return;

  // Skip chrome-extension and non-http requests
  const url = event.request.url;
  if (!url.startsWith('http')) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;

      return fetch(event.request).then((response) => {
        // Cache fresh, valid, non-opaque responses
        if (response && response.status === 200 && response.type !== 'opaque') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      }).catch(() => {
        // Offline fallback: serve app shell for navigation requests
        if (event.request.destination === 'document') {
          return caches.match('./index.html');
        }
      });
    })
  );
});

/* ── 6. FCM Background Message Handler ──────────────────────────────────────
   Called when a push arrives and the app is NOT in the foreground.
   Firebase automatically calls this; we use it to show a branded notification
   with our Spider-Man icon and "THWIP!" branding.
   ─────────────────────────────────────────────────────────────────────────── */
messaging.onBackgroundMessage((payload) => {
  console.log('[SW] FCM background message received:', payload);

  // Pull data from FCM payload — the backend should send these fields
  const notification = payload.notification || {};
  const data         = payload.data         || {};

  const title = notification.title || 'THWIP! 🕷️';
  const body  = notification.body  || data.body || 'Class starting soon!';

  // The URL to open when user taps the notification
  // Backend should include data.url = './?from=notification'
  const targetUrl = data.url || './';

  self.registration.showNotification(title, {
    body,
    icon:    './crouch.png',   // Spider-Man crouching — our brand icon
    badge:   './crouch.png',   // Small monochrome icon shown in status bar (Android)
    tag:     'thwip-reminder', // Replaces existing notification of same tag
    vibrate: [200, 100, 200, 100, 200],
    requireInteraction: true,  // Notification stays until user dismisses (Android)
    data: { url: targetUrl },
    actions: [
      { action: 'open',    title: '📅 Open App'    },
      { action: 'dismiss', title: '✕ Dismiss'      },
    ],
  });
});

/* ── 7. Notification Click Handler ──────────────────────────────────────────
   Routes user back into the PWA when they tap a THWIP notification.
   Focuses an existing open tab if available; otherwise opens a new window.
   ─────────────────────────────────────────────────────────────────────────── */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  // 'dismiss' action — just close, do nothing else
  if (event.action === 'dismiss') return;

  const targetUrl = (event.notification.data && event.notification.data.url)
    ? event.notification.data.url
    : './';

  event.waitUntil(
    clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        // Find an already-open tab showing our app
        for (const client of windowClients) {
          if (client.url.includes(self.location.origin) && 'focus' in client) {
            return client.focus();
          }
        }
        // No open tab → open a new one
        if (clients.openWindow) {
          return clients.openWindow(targetUrl);
        }
      })
  );
});











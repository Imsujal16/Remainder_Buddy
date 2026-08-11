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
const CACHE_NAME   = 'thwip-v62';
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
   iOS IMPORTANT: actions[], vibrate[], and requireInteraction are NOT supported
   on iOS and will cause showNotification() to silently fail.
   Always use absolute URLs for icon/badge.
   ─────────────────────────────────────────────────────────────────────────── */
const PWA_ORIGIN = 'https://remainder-buddy.vercel.app';

function showThwipNotification(title, body, targetUrl) {
  return self.registration.showNotification(title, {
    body,
    icon:  PWA_ORIGIN + '/crouch.png',  // absolute URL — required for iOS
    badge: PWA_ORIGIN + '/crouch.png',  // absolute URL — required for iOS
    tag:   'thwip-reminder',
    data:  { url: targetUrl || PWA_ORIGIN },
    // NOTE: actions[], vibrate[], requireInteraction omitted — iOS drops the
    // entire notification silently if any unsupported option is present.
  });
}

// Tracks messageIds already shown by onBackgroundMessage so the raw push
// event handler below doesn't double-show on Chrome/Android.
const _shownMessages = new Set();

// Primary handler: Firebase SDK intercepts the raw push and calls this.
messaging.onBackgroundMessage((payload) => {
  console.log('[SW] FCM background message received:', payload);
  const notification = payload.notification || {};
  const data         = payload.data         || {};
  const title = notification.title || data.title || 'THWIP! 🕷️';
  const body  = notification.body  || data.body  || 'Class starting soon!';
  const url   = data.url || PWA_ORIGIN;
  // Mark this payload as handled so the push event below skips it
  const msgId = data.subject + data.timeLabel + data.type;
  if (msgId) _shownMessages.add(msgId);
  return showThwipNotification(title, body, url);
});

self.addEventListener('push', (event) => {
  // Only used as a fallback on iOS where onBackgroundMessage may not fire.
  if (!event.data) return;
  try {
    const payload = event.data.json();
    const n = payload.notification || {};
    const d = payload.data         || {};
    const title = n.title || d.title || 'THWIP! 🕷️';
    const body  = n.body  || d.body  || 'Class starting soon!';
    const url   = d.url || PWA_ORIGIN;
    const msgId = d.subject + d.timeLabel + d.type;
    // If onBackgroundMessage already showed this notification, skip.
    if (msgId && _shownMessages.has(msgId)) {
      _shownMessages.delete(msgId); // cleanup
      return;
    }
    event.waitUntil(showThwipNotification(title, body, url));
  } catch (e) {
    console.warn('[SW] Raw push parse error:', e);
  }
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

/* ── 8. Auto Token Refresh — THE GLOBAL FIX ────────────────────────────────
   Fires automatically when iOS or Chrome rotates the push subscription.
   Swaps old expired token → new token in Firestore with zero user action.
   ─────────────────────────────────────────────────────────────────────────── */

function readThwipMeta() {
  return new Promise((resolve) => {
    const req = indexedDB.open('thwip', 1);
    req.onerror   = () => resolve(null);
    req.onsuccess = (e) => {
      const idb = e.target.result;
      if (!idb.objectStoreNames.contains('meta')) { idb.close(); return resolve(null); }
      const get = idb.transaction('meta', 'readonly').objectStore('meta').get('fcm_meta');
      get.onsuccess = () => { idb.close(); resolve(get.result || null); };
      get.onerror   = () => { idb.close(); resolve(null); };
    };
  });
}

function writeThwipMeta(data) {
  return new Promise((resolve) => {
    const req = indexedDB.open('thwip', 1);
    req.onerror = () => resolve();
    // IMPORTANT: onupgradeneeded must be wired here too.
    // If the SW runs writeThwipMeta before the main page has opened the DB
    // (e.g. fresh install where SW activates before first page load),
    // the DB is created without the meta store and the write silently fails.
    req.onupgradeneeded = (e) => {
      const idb = e.target.result;
      if (!idb.objectStoreNames.contains('meta')) {
        idb.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = (e) => {
      const idb = e.target.result;
      const tx  = idb.transaction('meta', 'readwrite');
      tx.objectStore('meta').put(data);
      tx.oncomplete = () => { idb.close(); resolve(); };
      tx.onerror    = () => { idb.close(); resolve(); };
    };
  });
}

self.addEventListener('pushsubscriptionchange', (event) => {
  console.log('[SW] pushsubscriptionchange — auto-refreshing FCM token');

  const refresh = async () => {
    try {
      const meta     = await readThwipMeta();
      const oldToken = meta?.token || null;

      // Ask Firebase SDK for the new token tied to the new subscription
      const newToken = await firebase.messaging().getToken({
        vapidKey: 'BIhEfKennJV3s-s3_JeAoCO2MdDL_GczCQw7ckgSQyGKIG0pgNj98l5NeWkb-YQCiYZSkel_uB_-6E4Rj_e9GmI',
        serviceWorkerRegistration: self.registration,
      });

      if (!newToken || newToken === oldToken) return;

      // Swap in Firestore via API — no Firebase Admin needed client-side
      await fetch(PWA_ORIGIN + '/api/refresh-token', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ oldToken, newToken, section: meta?.section }),
      });

      // Update local IndexedDB record
      if (meta) await writeThwipMeta({ ...meta, token: newToken });

      console.log('[SW] ✅ Token auto-refreshed:', newToken.slice(0, 16) + '…');
    } catch (err) {
      console.error('[SW] Token refresh failed:', err);
    }
  };

  event.waitUntil(refresh());
});







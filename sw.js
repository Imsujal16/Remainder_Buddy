/**
 * sw.js â€” Spider-Sense Service Worker
 *
 * Dual responsibility:
 *   1. Cache-first app-shell caching (offline PWA support)
 *   2. Firebase Cloud Messaging background notification handler
 *
 * Firebase Messaging uses the compat SDK (importScripts) because ES Modules
 * are not yet universally supported inside Service Workers.
 *
 * âš ï¸  IMPORTANT: The Firebase config below MUST exactly match the config in
 *     src/firebase-config.js. The SW runs in a separate context and cannot
 *     import from the main app's modules.
 *
 * â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â” 
 * â”‚  PASTE YOUR FIREBASE CONFIG IN THE SECTION MARKED BELOW     â”‚
 * â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
 */

/* ── 3. App Shell Cache ── */
const CACHE_NAME = 'thwip-v184';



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
  './src/auth.js',
  './src/auth-ui.js',
  './src/community.js',
  './src/community-ui.js',
  './src/classroom.js',
  './src/classroom-ui.js',
  './src/sound.js',
  './src/vault.js',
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
  './sp_action.png',
  './sp_thinking.png',
  './sp_crouch_web.png',
  './sp_leap.png',
  './sp_swing_classic.png',
  './app-icon.jpg',
  './assets/weekend/spidey_tree_rest.jpg',
  './assets/weekend/spidey_rooftop_sunset.jpg',
  './assets/weekend/spidey_sunrise_swing.jpg',
  './assets/weekend/spidey_arch_stroll.jpg',
  './assets/weekend/spidey_phone_chill.jpg',
  './assets/weekend/spidey_train_hero.jpg',
  './assets/weekend/spidey_paper_read.jpg',
  './assets/weekend/spidey_web_hammock.jpg',
  './assets/weekend/spidey_river_swim.jpg',
  './assets/weekend/spidey_tree_camera.jpg',
  './assets/weekend/spidey_flower_garden.jpg',
  './assets/weekend/spidey_kite_field.jpg',
  './assets/weekend/spidey_ancient_tree.jpg',
  './assets/weekend/spidey_miles_gwen_sunset.jpg',
  './assets/weekend/spidey_5th_ave_swing.jpg',
  './assets/weekend/spidey_neon_city_night.jpg',
  './assets/weekend/spidey_spire_sunset.jpg',
  './assets/weekend/spidey_wall_sunset.jpg',
  './assets/weekend/spidey_water_tower.jpg',
  './assets/weekend/spidey_taxi_roof.jpg',
  './assets/weekend/spidey_venice_canal.jpg',
  './assets/weekend/spidey_tightrope_arch.jpg',
  './assets/weekend/spidey_farm_grateful.jpg',
  './assets/weekend/spidey_ghibli_hills.jpg',
  './assets/weekend/spidey_sunburst_skyscrapers.jpg',
  './assets/weekend/spidey_cloud_watcher.jpg',
  './assets/weekend/spidey_brand_new_day_smoke.jpg',
  './assets/weekend/spidey_meadow_reflection.jpg',
  // External CDN URLs intentionally excluded from pre-cache:
  // - SheetJS is lazy-loaded on demand (only needed when user uploads a file)
  // - Google Fonts loads from browser cache naturally after first visit
];

/* â”€â”€ 4. SW Lifecycle â”€â”€ */

self.addEventListener('install', (event) => {
  // Cache all shell assets, then immediately take over â€”
  // no user action needed. All users get the update on next visit.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        ASSETS_CACHE.map((url) =>
          cache.add(url).catch((err) => {
            console.warn('[SW] Skipped optional asset during install:', url, err);
          })
        )
      )
    ).then(() => self.skipWaiting())  // â† activate immediately, no waiting
  );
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

/* â”€â”€ Handle SKIP_WAITING message from the update modal in app.js â”€â”€ */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

/* ── 5. Fetch Strategy ──────────────────────────────────────────────────────
   App shell (HTML / CSS / JS / navigations): Network-first.
     → Always tries the network so iOS Safari PWA users get fresh code on every
       load. Falls back to cache only when genuinely offline.
   Static media (images, sounds, fonts, icons): Cache-first.
     → Served instantly from cache; only hits the network on a cache miss.
   ────────────────────────────────────────────────────────────────────────── */
const APP_SHELL_EXTENSIONS = ['.html', '.css', '.js'];

self.addEventListener('fetch', (event) => {
  // Only handle GET — FCM uses POST internally
  if (event.request.method !== 'GET') return;

  // Skip chrome-extension and non-http requests
  const url = event.request.url;
  if (!url.startsWith('http')) return;

  const isAppShell =
    APP_SHELL_EXTENSIONS.some((ext) => url.includes(ext)) ||
    event.request.mode === 'navigate';

  if (isAppShell) {
    // Network-first: always try to get the freshest HTML/CSS/JS.
    // Falls back to cache only when offline.
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() =>
          caches.match(event.request).then((cached) => {
            if (cached) return cached;
            if (event.request.destination === 'document') {
              return caches.match('./index.html');
            }
          })
        )
    );
  } else {
    // Cache-first: images, sounds, fonts, icons — rarely change,
    // so serve instantly from cache and only hit network on a miss.
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((response) => {
          if (response && response.status === 200 && response.type !== 'opaque') {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        });
      })
    );
  }
});

/* â”€â”€ 6. FCM Background Message Handler â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
   Called when a push arrives and the app is NOT in the foreground.
   iOS IMPORTANT: actions[], vibrate[], and requireInteraction are NOT supported
   on iOS and will cause showNotification() to silently fail.
   Always use absolute URLs for icon/badge.
   â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
const APP_VERSION = '4.7.4';
const PWA_ORIGIN = 'https://remainder-buddy.vercel.app';

function showThwipNotification(title, body, targetUrl) {
  return self.registration.showNotification(title, {
    body,
    icon:  PWA_ORIGIN + '/app-icon.jpg',  // absolute URL â€” required for iOS
    badge: PWA_ORIGIN + '/crouch.png',  // must be transparent PNG for Android/iOS badge
    tag:   'thwip-reminder',
    data:  { url: targetUrl || PWA_ORIGIN },
    // NOTE: actions[], vibrate[], requireInteraction omitted â€” iOS drops the
    // entire notification silently if any unsupported option is present.
  });
}

// Single unified handler â€” works on iOS, Chrome, and Android.
// onBackgroundMessage was removed because:
//   1. iOS restarts the SW between onBackgroundMessage and push, making
//      the _shownMessages dedup Set useless (it's empty on restart).
//   2. The raw push event fires exactly once on ALL platforms.
self.addEventListener('push', (event) => {
  if (!event.data) return;
  let title = 'THWIP! ðŸ•·ï¸';
  let body  = 'Class starting soon!';
  let url   = PWA_ORIGIN;
  try {
    const payload = event.data.json();
    const n = payload.notification || {};
    const d = payload.data         || {};
    title = n.title || d.title || title;
    body  = n.body  || d.body  || body;
    url   = d.url   || PWA_ORIGIN;
  } catch (e) {
    console.warn('[SW] Push parse error:', e);
  }
  event.waitUntil(showThwipNotification(title, body, url));
});

/* â”€â”€ 7. Notification Click Handler â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
   Routes user back into the PWA when they tap a THWIP notification.
   Focuses an existing open tab if available; otherwise opens a new window.
   â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  // 'dismiss' action â€” just close, do nothing else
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
        // No open tab â†’ open a new one
        if (clients.openWindow) {
          return clients.openWindow(targetUrl);
        }
      })
  );
});

/* â”€â”€ 8. Auto Token Refresh â€” THE GLOBAL FIX â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
   Fires automatically when iOS or Chrome rotates the push subscription.
   Swaps old expired token â†’ new token in Firestore with zero user action.
   â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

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
  // The Firebase Messaging SDK has been removed from this SW to prevent
  // duplicate notifications. Token refresh is handled by messaging open
  // app tabs to call requestFCMToken() themselves.
  console.log('[SW] pushsubscriptionchange â€” notifying open clients to refresh token');

  const refresh = async () => {
    try {
      const openClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of openClients) {
        client.postMessage({ type: 'REFRESH_FCM_TOKEN' });
      }
      // If no open clients, the user will re-register the next time they open the app.
      console.log('[SW] Notified', openClients.length, 'client(s) to refresh FCM token.');
    } catch (err) {
      console.error('[SW] pushsubscriptionchange error:', err);
    }
  };

  event.waitUntil(refresh());
});




















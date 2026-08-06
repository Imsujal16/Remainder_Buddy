/**
 * firebase-config.js — Web Slinger Reminders
 *
 * Initializes Firebase App, Firestore, and Firebase Cloud Messaging (FCM).
 * Uses the Firebase v9 Modular SDK loaded from the Google CDN.
 *
 * ┌─────────────────────────────────────────────────────────────┐
 * │  HOW TO SET UP:                                             │
 * │                                                             │
 * │  1. Go to https://console.firebase.google.com              │
 * │  2. Create a project (or open existing)                     │
 * │  3. Add a Web App, copy the firebaseConfig object below     │
 * │  4. Project Settings → Cloud Messaging → Web Push certs    │
 * │     → Generate key pair → copy the VAPID key below         │
 * │  5. Enable Firestore: Build → Firestore Database           │
 * │  6. Enable Cloud Messaging: Build → Cloud Messaging        │
 * └─────────────────────────────────────────────────────────────┘
 */

// ── STEP 1: Paste your Firebase config here ──────────────────────────────────
// Replace ALL placeholder values with your actual project credentials.
// You can find these in: Firebase Console → Project Settings → General → Your Apps
const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyBuaVKFmO_XEZ12q8Ro2kdiQ7FkecQiYcA",
  authDomain:        "slinger-buddy.firebaseapp.com",
  projectId:         "slinger-buddy",
  storageBucket:     "slinger-buddy.firebasestorage.app",
  messagingSenderId: "219750102323",
  appId:             "1:219750102323:web:7e6353ab48422521d7fa46",
  measurementId:     "G-Y00BTC0SSS",
};

// ── STEP 2: Paste your VAPID public key here ─────────────────────────────────
// Firebase Console → Project Settings → Cloud Messaging → Web Push certificates
// Click "Generate key pair" → copy the Key Pair string
const VAPID_KEY = 'BIhEfKennJV3s-s3_JeAoCO2MdDL_GczCQw7ckgSQyGKIG0pgNj98l5NeWkb-YQCiYZSkel_uB_-6E4Rj_e9GmI';

// ── Firestore collection name ─────────────────────────────────────────────────
// Each document = one device, keyed by FCM token
const COLLECTION = 'schedules';

// ─────────────────────────────────────────────────────────────────────────────
// Firebase SDK (v10 Modular — loaded from Google CDN, no npm needed)
// ─────────────────────────────────────────────────────────────────────────────
import { initializeApp, getApps }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getFirestore, doc, setDoc, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { getMessaging, getToken, onMessage }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js';

// ── Singleton init (guard against double-initialisation in hot-reload) ────────
const _app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);

/** Firestore database instance */
export const db = getFirestore(_app);

/** Firebase Messaging instance */
const _messaging = getMessaging(_app);

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Request notification permission and generate an FCM device token.
 *
 * Uses the already-registered sw.js as the Firebase Messaging Service Worker
 * (passed explicitly via serviceWorkerRegistration so Firebase does NOT look
 * for the default firebase-messaging-sw.js file).
 *
 * @returns {Promise<string|null>}  FCM token string, or null if denied/error
 */
export async function requestFCMToken() {
  try {
    // 1. Ask permission (browser prompt)
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      console.warn('[THWIP] Notification permission denied.');
      return null;
    }

    // 2. Get the already-registered Service Worker for this scope
    //    Falls back to registering sw.js if somehow not yet registered.
    let swReg = await navigator.serviceWorker.getRegistration('./');
    if (!swReg) {
      swReg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      await navigator.serviceWorker.ready;
    }

    // 3. Generate FCM token using our custom SW registration
    const token = await getToken(_messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: swReg,
    });

    if (!token) {
      console.warn('[THWIP] FCM token generation returned empty.');
      return null;
    }

    console.log('[THWIP] FCM token acquired:', token.slice(0, 20) + '…');
    return token;

  } catch (err) {
    // Don't crash the app — FCM is progressive enhancement
    console.error('[THWIP] FCM token error:', err);
    return null;
  }
}

/**
 * Save the device token + full timetable to Firestore.
 *
 * Firestore path: schedules/{deviceToken}
 * Document fields:
 *   token         — FCM device token (document ID, also stored as field)
 *   section       — e.g. '24-CSE III'
 *   timetable     — full Array of Reminder objects from xlsx-parser
 *   lastUpdated   — server timestamp (updated on every re-upload)
 *   createdAt     — server timestamp (only set on first write via merge)
 *
 * @param {string}  token      FCM device token
 * @param {string}  section    Selected section name
 * @param {Array}   timetable  Parsed Reminder objects
 * @param {Array}   chosenSubjects  Array of chosen subject names
 * @returns {Promise<void>}
 */
export async function saveTimetableToFirestore(token, section, timetable, chosenSubjects = null) {
  if (!token || !section || !timetable?.length) {
    console.warn('[THWIP] saveTimetableToFirestore: missing params, skipping.');
    return;
  }

  try {
    const docRef = doc(db, COLLECTION, token);
    await setDoc(docRef, {
      token,
      section,
      timetable,           // Full array — Firestore 1MB doc limit is plenty for one semester
      chosenSubjects,      // Null = all subjects; array = filtered list
      lastUpdated: serverTimestamp(),
    }, { merge: true });   // merge:true preserves createdAt on subsequent uploads

    console.log(`[THWIP] Firestore: saved ${timetable.length} events for ${section}`);
  } catch (err) {
    console.error('[THWIP] Firestore write error:', err);
    throw err; // Re-throw so the caller can show a toast
  }
}

/**
 * Register a foreground message handler (app is open + visible).
 * FCM foreground messages are NOT shown automatically — we render them
 * as comic-style toasts via the existing renderToast system instead.
 *
 * @param {Function} toastFn   renderToast(title, body, icon, duration)
 */
export function initForegroundMessages(toastFn) {
  onMessage(_messaging, (payload) => {
    console.log('[THWIP] Foreground FCM message:', payload);
    const { title = 'THWIP! 🕷️', body = '' } = payload.notification || {};
    if (typeof toastFn === 'function') {
      toastFn(title, body, '🔔', 7000);
    }
  });
}

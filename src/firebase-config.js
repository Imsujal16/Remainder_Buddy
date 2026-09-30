/**
 * firebase-config.js — Spider-Sense
 *
 * ── ARCHITECTURE: Section-based Firestore ─────────────────────────────────────
 *
 *  OLD (per-user, doesn't scale):
 *    schedules/{fcm_token}  →  { token, timetable, chosenSubjects }
 *    2000 users = 2000 docs read every cron tick = 1.32M reads/day  ❌
 *
 *  NEW (per-section, O(sections) not O(users)):
 *    sections/{sectionId}   →  { section, timetable, tokens: { [token]: { chosenSubjects } } }
 *    20 sections = 20 docs read every cron tick = 13,200 reads/day  ✅
 *
 *  Stays on Firestore free Spark plan (50K reads/day) even at 2K+ students.
 * ──────────────────────────────────────────────────────────────────────────────
 */

// ── STEP 1: Paste your Firebase config here ───────────────────────────────────
const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyBuaVKFmO_XEZ12q8Ro2kdiQ7FkecQiYcA",
  authDomain:        "slinger-buddy.firebaseapp.com",
  projectId:         "slinger-buddy",
  storageBucket:     "slinger-buddy.firebasestorage.app",
  messagingSenderId: "219750102323",
  appId:             "1:219750102323:web:7e6353ab48422521d7fa46",
  measurementId:     "G-Y00BTC0SSS",
};

// ── STEP 2: Paste your VAPID public key here ──────────────────────────────────
const VAPID_KEY = 'BIhEfKennJV3s-s3_JeAoCO2MdDL_GczCQw7ckgSQyGKIG0pgNj98l5NeWkb-YQCiYZSkel_uB_-6E4Rj_e9GmI';

// ── Firestore collection: one doc per SECTION, not per user ───────────────────
const SECTIONS_COL = 'sections';

// ─────────────────────────────────────────────────────────────────────────────
// Firebase SDK (v10 Modular — loaded from Google CDN, no npm needed)
// ─────────────────────────────────────────────────────────────────────────────
import { initializeApp, getApps }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getFirestore, doc, getDoc, setDoc, updateDoc, getDocs, collection, serverTimestamp, deleteField }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { getMessaging, getToken, deleteToken, onMessage }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js';

// ── Singleton init ────────────────────────────────────────────────────────────
const _app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);

/** Firestore database instance */
export const db = getFirestore(_app);

/** Firebase Messaging instance */
const _messaging = getMessaging(_app);

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Normalize a section name into a safe Firestore document ID.
 * "24-CSE VI" → "24-CSE_VI"
 */
function normalizeSectionId(section) {
  return section.trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '');
}

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Request notification permission and generate an FCM device token.
 * @returns {Promise<string|null>}
 */
export async function requestFCMToken() {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      console.warn('[THWIP] Notification permission denied.');
      return null;
    }

    let swReg = await navigator.serviceWorker.getRegistration('./');
    if (!swReg) {
      swReg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      await navigator.serviceWorker.ready;
    }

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
    console.error('[THWIP] FCM token error:', err);
    return null;
  }
}

/**
 * Like requestFCMToken() but forces a brand-new APNs/web-push subscription.
 *
 * ONLY call this from the onboarding "Allow Notifications" step.
 * Never call from dashboard or any flow that runs silently in the background,
 * because deleteToken() immediately invalidates the old token in Firestore
 * BEFORE a new one has been saved.
 *
 * Why this is needed on iOS:
 *   The FCM SDK caches the push token internally. On iOS, Safari silently
 *   rotates or expires the underlying APNs web-push subscription without
 *   telling the SDK, so getToken() keeps returning the same stale token.
 *   Firebase accepts it (says SUCCESS) but Apple's APNs drops it silently.
 *   deleteToken() clears the SDK cache and forces a fresh APNs handshake.
 */
export async function requestFCMTokenFresh() {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      console.warn('[THWIP] Notification permission denied.');
      return null;
    }

    let swReg = await navigator.serviceWorker.getRegistration('./');
    if (!swReg) {
      swReg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      await navigator.serviceWorker.ready;
    }

    // Force-delete the cached token so a brand-new APNs subscription is created.
    const existingToken = localStorage.getItem('fcm_token');
    if (existingToken) {
      localStorage.setItem('fcm_token_prev', existingToken);
    }
    try {
      await deleteToken(_messaging);
      console.log('[THWIP] Old FCM token deleted — requesting fresh token…');
    } catch (delErr) {
      // Throws if no previous token exists — that's fine.
      console.log('[THWIP] deleteToken (non-fatal):', delErr?.message);
    }

    const token = await getToken(_messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: swReg,
    });

    if (!token) {
      console.warn('[THWIP] FCM fresh token generation returned empty.');
      return null;
    }

    localStorage.setItem('fcm_token', token);
    console.log('[THWIP] FCM fresh token acquired:', token.slice(0, 20) + '…');
    return token;

  } catch (err) {
    console.error('[THWIP] FCM fresh token error:', err);
    return null;
  }
}

/**
 * Save this device's token + timetable into the shared section document.
 *
 * Firestore path: sections/{sectionId}
 *
 * setDoc with merge:true will:
 *   - CREATE the section doc if it doesn't exist yet
 *   - MERGE this token into the tokens map without touching other users' tokens
 *
 * @param {string}      token
 * @param {string}      section
 * @param {Array}       timetable
 * @param {Array|null}  chosenSubjects
 */
export async function saveTimetableToFirestore(token, section, timetable, chosenSubjects = null, userName = null) {
  if (!token || !section || !timetable?.length) {
    console.warn('[THWIP] saveTimetableToFirestore: missing params, skipping.');
    return;
  }
  try {
    const sectionId = normalizeSectionId(section);
    const docRef    = doc(db, SECTIONS_COL, sectionId);

    // Resolve name: prefer explicit arg → localStorage → existing Firestore name → fallback
    let localName = (userName && userName.trim()) || localStorage.getItem('user_name') || '';
    if (!localName) {
      // Read the existing name from Firestore for this token so we never overwrite
      // a user-set name with 'Anonymous Hero' during a silent background re-sync.
      try {
        const existingDoc = await getDoc(docRef);
        const existingName = existingDoc.exists() ? existingDoc.data()?.tokens?.[token]?.name : null;
        localName = (existingName && existingName.trim()) ? existingName : 'Anonymous Hero';
      } catch {
        localName = 'Anonymous Hero';
      }
    }
    const resolvedName = localName;
    // Read communityNotifs preference from localStorage so re-syncs never wipe it.
    // null (never set) → true (opted in by default). '0' → false (opted out).
    const communityNotifsEnabled = localStorage.getItem('community_notifs') !== '0';
    const tokenData = {
      name:            resolvedName,
      chosenSubjects:  chosenSubjects || [],
      registeredAt:    serverTimestamp(),
      communityNotifs: communityNotifsEnabled,
    };

    // ── Remove this token from any OTHER section it may exist in ──────────────
    // Runs when: (a) the FCM token physically rotated, OR (b) the user switched
    // sections (same token, different section). Without (b), the token stays
    // registered in the OLD section and the user receives notifications from it.
    const prevToken   = localStorage.getItem('fcm_token_prev');
    const prevSection = localStorage.getItem('fcm_registered_section');
    const tokenChanged   = prevToken && prevToken !== token;
    const sectionChanged = prevSection && prevSection !== sectionId;

    if (tokenChanged || sectionChanged) {
      try {
        const allSections = await getDocs(collection(db, SECTIONS_COL));
        for (const secDoc of allSections.docs) {
          const secData = secDoc.data();
          const updates = {};
          // Remove the CURRENT token from every section that isn't the new one
          if (secDoc.id !== sectionId && secData?.tokens?.[token]) {
            updates[`tokens.${token}`] = deleteField();
          }
          // Also remove any rotated-away prevToken from everywhere
          if (tokenChanged && secData?.tokens?.[prevToken]) {
            updates[`tokens.${prevToken}`] = deleteField();
          }
          if (Object.keys(updates).length > 0) {
            await updateDoc(secDoc.ref, updates);
            console.log(`[THWIP] Cleaned stale token(s) from section: ${secDoc.id}`);
          }
        }
        if (tokenChanged) localStorage.removeItem('fcm_token_prev');
      } catch (cleanErr) {
        console.warn('[THWIP] Stale token cleanup failed (non-fatal):', cleanErr);
      }
    }
    // Always persist the section we're registering in so the next call can detect a switch.
    localStorage.setItem('fcm_registered_section', sectionId);

    // ── Filter timetable to ONLY this section's entries ──────────────────────
    // The parsed XLSX contains ALL sections' rows. We must strip out other
    // sections' data before saving, otherwise the cron fires notifications
    // for classes that belong to other sections (e.g. 24-CSE_II classes
    // appearing in 24-CSE_VI's Firestore doc).
    const sectionTimetable = timetable.filter(r => {
      if (!r.section) return true; // entry has no section tag → keep (legacy)
      return normalizeSectionId(r.section) === sectionId;
    });

    // Deduplicate by day+hour+minute+subject to keep the doc clean
    const seen = new Set();
    const cleanTimetable = sectionTimetable.filter(r => {
      const key = `${r.day}-${r.hour}-${r.minute}-${r.subject}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    // Attempt to update an existing section doc.
    // ALWAYS write the timetable field to clear any previously saved
    // cross-section contamination from older uploads.
    const isRealToken = token && !token.startsWith('dev_');

    try {
      const updatePayload = {
        section,
        timetable: cleanTimetable,
        updatedAt: serverTimestamp(),
      };
      if (isRealToken) {
        updatePayload[`tokens.${token}`] = tokenData;
      }
      await updateDoc(docRef, updatePayload);
    } catch (updateErr) {
      if (updateErr.code === 'not-found') {
        // First student to register for this section — create the doc.
        await setDoc(docRef, {
          section,
          timetable: cleanTimetable,
          updatedAt: serverTimestamp(),
          tokens: isRealToken ? { [token]: tokenData } : {},
        });
      } else {
        throw updateErr;
      }
    }

    // ── Persist to IndexedDB so the Service Worker can auto-refresh the token
    // when iOS/Chrome rotates the push subscription (pushsubscriptionchange event).
    // The SW has no access to localStorage, but can read IndexedDB.
    try {
      const idb = await openThwipDB();
      const tx  = idb.transaction('meta', 'readwrite');
      tx.objectStore('meta').put({ key: 'fcm_meta', token, section: sectionId, chosenSubjects: chosenSubjects || [] });
      await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
      idb.close();
    } catch (idbErr) {
      console.warn('[THWIP] IndexedDB write failed (non-fatal):', idbErr);
    }

    console.log(`[THWIP] Firestore: saved section "${section}" for key …${token.slice(-8)}`);
  } catch (err) {
    console.error('[THWIP] Firestore write error:', err);
    throw err;
  }
}

/** Open (or create) the THWIP IndexedDB for SW-accessible meta storage. */
function openThwipDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('thwip', 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror   = (e) => reject(e.target.error);
  });
}

/**
 * Register a foreground message handler (app is open + visible).
 * @param {Function} toastFn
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

/**
 * Toggle community post push notifications for this device.
 *
 * Uses a dot-path Firestore update so only the communityNotifs sub-field
 * is written — name, chosenSubjects, registeredAt are untouched.
 *
 * @param {boolean} enabled  true = receive community notifs, false = opt out
 */
export async function updateCommunityNotifsPreference(enabled) {
  try {
    const token   = localStorage.getItem('fcm_token');
    const section = localStorage.getItem('selected_section');
    if (!token || !section) {
      console.warn('[THWIP] updateCommunityNotifsPreference: no token/section found');
      return;
    }
    const sectionId = section.trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '');
    const docRef    = doc(db, 'sections', sectionId);
    // Dot-path update: only writes tokens.{token}.communityNotifs — leaves other fields intact
    await updateDoc(docRef, { [`tokens.${token}.communityNotifs`]: enabled });
    localStorage.setItem('community_notifs', enabled ? '1' : '0');
    console.log('[THWIP] communityNotifs preference saved:', enabled);
  } catch (err) {
    console.warn('[THWIP] updateCommunityNotifsPreference failed:', err);
    throw err; // re-throw so the UI can show an error toast
  }
}

/**
 * Read the current community notifs preference from localStorage.
 * Default: true (opted in) — only returns false when explicitly set to '0'.
 */
export function isCommunityNotifsEnabled() {
  return localStorage.getItem('community_notifs') !== '0';
}

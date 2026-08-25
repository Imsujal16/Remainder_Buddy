/**
 * auth.js — Spider-Sense Phase 2
 *
 * Google Sign-In locked to @bmu.edu.in domain.
 * Stores user profile in Firestore: users/{uid}
 * Exposes reactive auth state via onAuthChange().
 *
 * Auth is OPTIONAL — push notifications work without login.
 * Sign-in is only required for: Community Feed, Classroom Sync, Cloud Backup.
 */

import { initializeApp, getApps }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as _fbSignOut,
  onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

// ── Re-use the already-initialised Firebase app ───────────────────────────────
const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyBuaVKFmO_XEZ12q8Ro2kdiQ7FkecQiYcA",
  authDomain:        "slinger-buddy.firebaseapp.com",
  projectId:         "slinger-buddy",
  storageBucket:     "slinger-buddy.firebasestorage.app",
  messagingSenderId: "219750102323",
  appId:             "1:219750102323:web:7e6353ab48422521d7fa46",
};

const _app  = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
const _auth = getAuth(_app);
const _db   = getFirestore(_app);

const ALLOWED_DOMAIN = 'bmu.edu.in';
const USERS_COL      = 'users';

// ── Module-level state ────────────────────────────────────────────────────────
let _currentUser = null; // Firebase User | null
let _userProfile = null; // Firestore profile | null
const _listeners = [];   // onAuthChange callbacks

// ── Auth state listener (fires on every page load automatically) ──────────────
onAuthStateChanged(_auth, async (fbUser) => {
  if (fbUser) {
    // Validate domain even on restore (user could have switched accounts)
    const domain = fbUser.email?.split('@')[1];
    if (domain !== ALLOWED_DOMAIN) {
      console.warn('[AUTH] Non-BMU account detected on restore — signing out.');
      await _fbSignOut(_auth);
      return;
    }
    _currentUser = fbUser;
    _userProfile = await _loadProfile(fbUser);
  } else {
    _currentUser = null;
    _userProfile = null;
  }
  _notify();
});

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Sign in with Google — popup.
 * Enforces @bmu.edu.in via hd hint + server-side email check.
 * @returns {{ user, profile } | { error: string }}
 */
export async function signInWithBMU() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    hd:     ALLOWED_DOMAIN,       // Google shows only BMU accounts in picker
    prompt: 'select_account',     // Always show account picker
  });

  try {
    const result = await signInWithPopup(_auth, provider);
    const fbUser = result.user;

    // Hard domain check — hd param is a UI hint, not a security guarantee
    const domain = fbUser.email?.split('@')[1];
    if (domain !== ALLOWED_DOMAIN) {
      await _fbSignOut(_auth);
      return { error: `Only @${ALLOWED_DOMAIN} accounts are allowed! 🕸️` };
    }

    // Load or create Firestore profile
    const profile = await _ensureProfile(fbUser);
    _currentUser  = fbUser;
    _userProfile  = profile;
    _notify();

    return { user: fbUser, profile };
  } catch (err) {
    // User closed popup — not a real error
    if (err.code === 'auth/popup-closed-by-user' ||
        err.code === 'auth/cancelled-popup-request') {
      return { error: null }; // silently ignore
    }
    console.error('[AUTH] Sign-in error:', err);
    return { error: err.message || 'Sign-in failed. Please try again.' };
  }
}

/**
 * Sign out the current user.
 */
export async function signOut() {
  await _fbSignOut(_auth);
  _currentUser = null;
  _userProfile = null;
  _notify();
}

/**
 * Register a callback to fire whenever auth state changes.
 * Callback receives: { user: FirebaseUser|null, profile: Object|null }
 * @param {Function} fn
 * @returns {Function} unsubscribe
 */
export function onAuthChange(fn) {
  _listeners.push(fn);
  // Fire immediately with current state
  fn({ user: _currentUser, profile: _userProfile });
  return () => {
    const i = _listeners.indexOf(fn);
    if (i !== -1) _listeners.splice(i, 1);
  };
}

/** Returns current Firebase User (or null if not signed in) */
export function getCurrentUser()    { return _currentUser; }

/** Returns current Firestore profile (or null) */
export function getCurrentProfile() { return _userProfile; }

/** Returns true if a @bmu.edu.in user is signed in */
export function isSignedIn()        { return !!_currentUser; }

/**
 * Save/update the hero alias for the current user.
 * @param {string} alias
 */
export async function saveHeroAlias(alias) {
  if (!_currentUser) return;
  const ref = doc(_db, USERS_COL, _currentUser.uid);
  await updateDoc(ref, { heroAlias: alias.trim(), updatedAt: serverTimestamp() });
  if (_userProfile) _userProfile.heroAlias = alias.trim();
  _notify();
}

// ─────────────────────────────────────────────────────────────────────────────
// INTERNAL HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse batch, branch, year from BMU email.
 * Email format: firstname.lastname.24cse@bmu.edu.in
 * → { batch: '2024', branch: 'CSE', batchCode: '24cse' }
 */
export function parseBMUEmail(email) {
  if (!email) return null;
  const local = email.split('@')[0]; // e.g. "sujal.jaiswal.24cse"
  const parts = local.split('.');    // ["sujal", "jaiswal", "24cse"]
  const code  = parts[parts.length - 1]; // "24cse"

  // Match pattern: digits + letters (e.g. "24cse", "23ece", "26me")
  const m = code.match(/^(\d{2})([a-z]+)$/i);
  if (!m) return null;

  const yr     = parseInt(m[1], 10);
  const branch = m[2].toUpperCase();     // "CSE"
  const batch  = yr >= 20 ? `20${yr}` : `19${yr}`; // "2024"

  return { batch, branch, batchCode: code.toLowerCase() };
}

/**
 * Load the user's Firestore profile doc, or return null.
 */
async function _loadProfile(fbUser) {
  try {
    const ref  = doc(_db, USERS_COL, fbUser.uid);
    const snap = await getDoc(ref);
    return snap.exists() ? snap.data() : null;
  } catch (e) {
    console.warn('[AUTH] Profile load failed:', e);
    return null;
  }
}

/**
 * Ensure a Firestore user profile exists.
 * Creates it on first sign-in, merges on subsequent logins.
 */
async function _ensureProfile(fbUser) {
  const ref  = doc(_db, USERS_COL, fbUser.uid);
  const snap = await getDoc(ref);

  const parsed = parseBMUEmail(fbUser.email);

  if (!snap.exists()) {
    // First sign-in: create the profile
    const profile = {
      uid:         fbUser.uid,
      email:       fbUser.email,          // real email — admin only visible
      displayName: fbUser.displayName || '',
      photoURL:    fbUser.photoURL    || '',
      heroAlias:   '',                    // user picks this in alias modal
      batch:       parsed?.batch   || '',
      branch:      parsed?.branch  || '',
      batchCode:   parsed?.batchCode || '',
      fcmToken:    localStorage.getItem('fcm_token') || '',
      // Phase 4 — Community Social Profile Fields
      avatarId:    'peter',
      bio:         '',
      statusText:  '',
      spiderRep:   0,
      isChatMuted: false,
      isPostMuted: false,
      createdAt:   serverTimestamp(),
      updatedAt:   serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } else {
    // Returning user — update FCM token + last seen
    const updates = {
      fcmToken:  localStorage.getItem('fcm_token') || snap.data().fcmToken || '',
      updatedAt: serverTimestamp(),
    };
    await updateDoc(ref, updates);
    return { ...snap.data(), ...updates };
  }
}

function _notify() {
  for (const fn of _listeners) {
    try { fn({ user: _currentUser, profile: _userProfile }); } catch (e) { /* ignore */ }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN and PROFILE HELPERS (Phase 4)
// ─────────────────────────────────────────────────────────────────────────────

/** Returns true if the given Firebase user is Sujal Jaiswal (admin). */
export function isAdmin(user) {
  if (!user) return false;
  const email = (user.email || '').toLowerCase().trim();
  return email === 'sujal.jaiswal.24cse@bmu.edu.in' || email === 'jaiswalsujal51@gmail.com';
}

/**
 * Update fields on the current user's Firestore profile.
 */
export async function updateHeroProfile(updates) {
  if (!_currentUser) return;
  const ref = doc(_db, USERS_COL, _currentUser.uid);
  const payload = Object.assign({}, updates, { updatedAt: serverTimestamp() });
  await updateDoc(ref, payload);
  if (_userProfile) Object.assign(_userProfile, payload);
  _notify();
}
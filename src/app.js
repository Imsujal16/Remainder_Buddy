/**
 * App Orchestrator â€” main entry point
 *
 * State persistence keys (localStorage):
 *   hasCompletedOnboarding  â†’ 'true' once timetable is uploaded + parsed
 *   pwa_onboarded           â†’ 'true' once all 5 onboarding steps are finished
 *   timetable_data          â†’ JSON string of all parsed Reminder objects
 *   timetable_sections      â†’ JSON string of section names found in the file
 *   selected_section        â†’ The user's chosen section name (e.g. '24-CSE III')
 *
 * Routing logic on boot:
 *   1. hasCompletedOnboarding=true AND valid timetable data â†’ Dashboard (skip everything)
 *   2. pwa_onboarded=false                                  â†’ Full 5-step Onboarding
 *   3. pwa_onboarded=true  but no timetable data            â†’ Dashboard (Upload tab)
 *
 * Update detection:
 *   - APP_VERSION is stamped into localStorage on every load.
 *   - When the SW finds a new version, a comic-themed update modal is shown.
 *   - Hero name modal is shown if user has timetable data but no saved name.
 */

/** ⬆️ Bump this string every time you deploy an update ⬆️ */
const APP_VERSION = '4.7.7';

import { initOnboarding } from './onboarding.js';
import { initDashboard }   from './dashboard.js';
import { initToasts, renderToast } from './notifications.js';
import { KNOWN_SECTIONS } from './xlsx-parser.js';
import { saveTimetableToFirestore, requestFCMToken } from './firebase-config.js';

const appRoot = document.getElementById('app-root');

/* ── Boot ── */
async function boot() {
  initToasts();

  // ── Guard #1: Timetable data exists → go straight to dashboard, skip everything ──
  // This is the primary fix for the refresh/state-reset bug.
  // hasCompletedOnboarding is written by processFile() in dashboard.js the moment
  // the XLSX is successfully parsed, ensuring this path is taken on every subsequent load.
  const hasData      = localStorage.getItem('hasCompletedOnboarding') === 'true';
  const hasOnboarded = localStorage.getItem('pwa_onboarded') === 'true';

  if (hasData) {
    const savedState = restoreState();
    if (savedState && savedState.timetable.length > 0) {
      // Kill tab_tour_active on every app reopen so guide toasts NEVER appear on cold start.
      // The tour is only meaningful during the live onboarding session; once the app
      // is closed and reopened, the tour window is gone.
      localStorage.removeItem('tab_tour_active');
      // ✅ Happy path: user has data → go directly to dashboard
      initDashboard(appRoot, savedState);
      registerSW();

      // â”€â”€ Hero name check: if user has no saved name, show name modal â”€â”€
      // This catches old-version users who never went through the name step.
      const savedName = localStorage.getItem('user_name');
      if (!savedName || !savedName.trim()) {
        // Slight delay so dashboard fully paints first
        setTimeout(() => {
          showHeroNameModal((name) => {
            syncFreshFCMTokenSilently(savedState, name);
          });
        }, 1200);
      } else {
        // âœ¨ Silently refresh & sync fresh FCM token in background on every app open!
        syncFreshFCMTokenSilently(savedState, savedName);
      }

      return;
    }
    // Data flag was set but JSON is corrupt/missing â€” fall through to re-upload
    localStorage.removeItem('hasCompletedOnboarding');
  }

  // â”€â”€ Guard #2: First-time user â†’ full onboarding â”€â”€
  if (!hasOnboarded) {
    initOnboarding(appRoot, async ({ selectedSection } = {}) => {
      const restored = restoreState();
      if (restored && restored.timetable.length > 0) {
        restored.selectedSection = selectedSection || restored.selectedSection;
        initDashboard(appRoot, restored);
      } else {
        // Finished onboarding but no XLSX yet â€” show Settings tab
        initDashboard(appRoot, {
          timetable: [],
          sections:  KNOWN_SECTIONS.map(s => s.trim()),
          selectedSection: selectedSection || null,
          activeTab: 'profile',
        });
        renderToast(
          'One last thing! 📂',
          'Upload your timetable .xlsx in Settings to activate reminders.',
          '🕷️',
          7000
        );
      }
    });

  } else {
    // ── Guard #3: Onboarded before, but timetable not found (cleared or never uploaded) ──
    localStorage.removeItem('tab_tour_active');
    const section = localStorage.getItem('selected_section');
    initDashboard(appRoot, {
      timetable: [],
      sections:  KNOWN_SECTIONS.map(s => s.trim()),
      selectedSection: section || null,
      activeTab: 'profile',
    });
    renderToast(
      'Welcome back! 📂',
      'Looks like your timetable needs reloading — drop the .xlsx in Settings.',
      '🕷️',
      6000
    );
  }

  registerSW();
}

/** Silent background token health check & Firestore update */
async function syncFreshFCMTokenSilently(savedState, savedName) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const freshToken = await requestFCMToken();
    if (freshToken && savedState?.selectedSection && savedState?.timetable?.length) {
      localStorage.setItem('fcm_token', freshToken);
      await saveTimetableToFirestore(
        freshToken,
        savedState.selectedSection,
        savedState.timetable,
        savedState.chosenSubjects,
        savedName || localStorage.getItem('user_name') || ''
      );
      console.log('[THWIP] âš¡ Daily silent FCM token refresh complete!');
    }
  } catch (err) {
    console.warn('[THWIP] Silent FCM token refresh error (non-fatal):', err);
  }
}

async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    console.log('[THWIP] SW registered:', reg.scope);

    // â”€â”€ Update detection: fires when browser finds a new SW waiting â”€â”€
    const listenForUpdate = (registration) => {
      // 1. If an update is ALREADY waiting in background
      if (registration.waiting) {
        showUpdateModal(registration);
        return;
      }

      // 2. If a new SW is currently installing
      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            showUpdateModal(registration);
          }
        });
      });
    };

    // Check immediately (catches a waiting SW that was already there)
    listenForUpdate(reg);

    // Also re-check after the update fetch resolves â€” fixes the race where
    // reg.update() hasn't finished by the time listenForUpdate runs above.
    reg.update().catch(() => {}).then(() => {
      if (!document.getElementById('thwip-update-modal')) {
        listenForUpdate(reg);
      }
    });

    // Eagerly re-check whenever user switches back to the app on phone
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        reg.update().catch(() => {});
        // Throttle FCM sync to max once per hour — prevents 20+ Firestore reads on every lock/unlock
        const lastSync = parseInt(localStorage.getItem('_last_fcm_sync') || '0', 10);
        if (Date.now() - lastSync > 60 * 60 * 1000) {
          const saved = restoreState();
          const sName = localStorage.getItem('user_name');
          if (saved && saved.timetable?.length) {
            localStorage.setItem('_last_fcm_sync', String(Date.now()));
            syncFreshFCMTokenSilently(saved, sName);
          }
        }
      }
    });

  } catch (e) {
    console.warn('[THWIP] SW registration failed:', e);
  }
}

/* â”€â”€ Comic Update Modal â”€â”€ */
function showUpdateModal(registration) {
  if (document.getElementById('thwip-update-modal')) return;

  const modal = document.createElement('div');
  modal.id = 'thwip-update-modal';
  modal.style.cssText = `
    position:fixed;inset:0;z-index:99999;
    background:rgba(0,0,0,0.65);
    display:flex;align-items:center;justify-content:center;
    padding:24px;
    font-family:'Bangers',cursive;
  `;
  modal.innerHTML = `
    <div style="
      background:#fff;
      border:4px solid #111;
      border-radius:8px;
      box-shadow:6px 6px 0 #111;
      max-width:340px;
      width:100%;
      padding:28px 24px 20px;
      text-align:center;
      position:relative;
    ">
      <div style="font-size:3rem;margin-bottom:8px;">⚡</div>
      <div style="font-size:1.8rem;letter-spacing:0.08em;color:#111;line-height:1.1;">SUIT UPGRADE<br>AVAILABLE!</div>
      <div style="font-family:'Comic Neue',cursive;font-size:0.88rem;margin:14px 0 20px;color:#444;font-weight:700;line-height:1.5;">
        A fresh version of Spider-Sense has just landed!<br>
        Reloading automatically in <span id="thwip-countdown">3</span>s… 🕸️
      </div>
      <button id="thwip-update-btn" style="
        width:100%;
        padding:13px;
        background:#E8392A;
        color:#fff;
        border:3px solid #111;
        border-radius:6px;
        font-family:'Bangers',cursive;
        font-size:1.3rem;
        letter-spacing:0.1em;
        cursor:pointer;
        box-shadow:4px 4px 0 #111;
      ">🚀 UPDATE NOW</button>
      <div style="font-family:'Comic Neue',cursive;font-size:0.7rem;color:#999;margin-top:10px;">v${APP_VERSION} ready to activate</div>
    </div>
  `;

  document.body.appendChild(modal);

  // Auto-reload countdown
  let secs = 3;
  const countEl = modal.querySelector('#thwip-countdown');
  const tick = setInterval(() => {
    secs--;
    if (countEl) countEl.textContent = secs;
    if (secs <= 0) { clearInterval(tick); doReload(); }
  }, 1000);

  let reloaded = false;
  function doReload() {
    if (reloaded) return;
    reloaded = true;
    clearInterval(tick);
    window.location.reload();
  }

  navigator.serviceWorker.addEventListener('controllerchange', doReload);

  modal.querySelector('#thwip-update-btn').addEventListener('click', () => {
    if (registration && registration.waiting) {
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    setTimeout(doReload, 400);
  });
}


/* â”€â”€ Hero Name Modal (for existing users with no saved name) â”€â”€ */
export function showHeroNameModal(onSave) {
  if (document.getElementById('thwip-name-modal')) return;

  const modal = document.createElement('div');
  modal.id = 'thwip-name-modal';
  modal.style.cssText = `
    position:fixed;inset:0;z-index:99998;
    background:rgba(0,0,0,0.65);
    display:flex;align-items:center;justify-content:center;
    padding:24px;
    font-family:'Bangers',cursive;
  `;
  modal.innerHTML = `
    <div style="
      background:#fff;
      border:4px solid #111;
      border-radius:8px;
      box-shadow:6px 6px 0 #111;
      max-width:340px;
      width:100%;
      padding:28px 24px 20px;
      text-align:center;
      position:relative;
    ">
      <div style="font-size:3rem;margin-bottom:8px;">ðŸ¦¸</div>
      <div style="font-size:1.7rem;letter-spacing:0.08em;color:#111;line-height:1.1;">WHAT'S YOUR<br>HERO ALIAS?</div>
      <div style="font-family:'Comic Neue',cursive;font-size:0.85rem;margin:12px 0 16px;color:#444;font-weight:700;line-height:1.5;">
        Enter your name so we know who's getting the reminders! ðŸ•·ï¸
      </div>
      <input id="thwip-name-input"
        type="text"
        maxlength="40"
        placeholder="e.g. Sujal"
        style="
          width:100%;
          padding:10px 14px;
          border:3px solid #111;
          border-radius:6px;
          font-family:'Comic Neue',cursive;
          font-weight:700;
          font-size:1rem;
          box-shadow:3px 3px 0 #111;
          box-sizing:border-box;
          outline:none;
          margin-bottom:14px;
          text-align:center;
        "
      >
      <div id="thwip-name-err" style="font-family:'Comic Neue',cursive;font-size:0.78rem;color:#E8392A;font-weight:700;min-height:18px;margin-bottom:8px;"></div>
      <button id="thwip-name-btn" style="
        width:100%;
        padding:13px;
        background:#1565C0;
        color:#fff;
        border:3px solid #111;
        border-radius:6px;
        font-family:'Bangers',cursive;
        font-size:1.3rem;
        letter-spacing:0.1em;
        cursor:pointer;
        box-shadow:4px 4px 0 #111;
        transition:transform 0.1s,box-shadow 0.1s;
      ">ðŸ•¸ï¸ LOCK IN ALIAS</button>
    </div>
  `;

  document.body.appendChild(modal);

  const input = modal.querySelector('#thwip-name-input');
  const errEl = modal.querySelector('#thwip-name-err');
  const btn   = modal.querySelector('#thwip-name-btn');

  input.focus();

  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') btn.click(); });

  btn.addEventListener('click', () => {
    const name = input.value.trim();
    if (!name) {
      errEl.textContent = 'âš ï¸ Please enter your name to continue!';
      input.style.borderColor = '#E8392A';
      input.focus();
      return;
    }
    localStorage.setItem('user_name', name);
    modal.remove();
    if (typeof onSave === 'function') onSave(name);
  });
}

/* â”€â”€ Restore persisted state from localStorage â”€â”€ */
function restoreState() {
  try {
    const ttRaw  = localStorage.getItem('timetable_data') || localStorage.getItem('timetable');
    const secRaw = localStorage.getItem('timetable_sections');
    const selSec = localStorage.getItem('selected_section');
    const chosenSubjectsRaw = localStorage.getItem('chosen_subjects');
    let chosenSubjects = null;
    try {
      if (chosenSubjectsRaw) chosenSubjects = JSON.parse(chosenSubjectsRaw);
    } catch { /* ignore */ }

    if (!ttRaw || !secRaw) return null;

    // Parse each independently so one corrupt value doesn't kill the whole restore
    let timetable, sections;
    try { timetable = JSON.parse(ttRaw); } catch { return null; }
    try { sections  = JSON.parse(secRaw); } catch { sections = []; }

    if (!Array.isArray(timetable) || timetable.length === 0) return null;

    // Normalise section names â€” trim trailing spaces present in the raw XLSX data
    const normSections = sections.map(s => String(s).trim()).filter(Boolean);
    const normSel = selSec ? selSec.trim() : null;

    // Match selected section loosely (handles trailing-space variants in the file)
    const matchedSection = normSections.find(s =>
      s === normSel ||
      s.replace(/\s+/g, '') === (normSel || '').replace(/\s+/g, '')
    ) || normSections[0] || null;

    return {
      timetable,
      sections: normSections,
      selectedSection: matchedSection,
      chosenSubjects,
      activeTab: 'today',
    };
  } catch (e) {
    console.warn('[THWIP] State restore failed:', e);
    return null;
  }
}

boot();










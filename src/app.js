/**
 * App Orchestrator — main entry point
 *
 * State persistence keys (localStorage):
 *   hasCompletedOnboarding  → 'true' once timetable is uploaded + parsed
 *   pwa_onboarded           → 'true' once all 5 onboarding steps are finished
 *   timetable_data          → JSON string of all parsed Reminder objects
 *   timetable_sections      → JSON string of section names found in the file
 *   selected_section        → The user's chosen section name (e.g. '24-CSE III')
 *
 * Routing logic on boot:
 *   1. hasCompletedOnboarding=true AND valid timetable data → Dashboard (skip everything)
 *   2. pwa_onboarded=false                                  → Full 5-step Onboarding
 *   3. pwa_onboarded=true  but no timetable data            → Dashboard (Upload tab)
 */

import { initOnboarding } from './onboarding.js';
import { initDashboard }   from './dashboard.js';
import { initToasts, renderToast } from './notifications.js';
import { KNOWN_SECTIONS } from './xlsx-parser.js';
import { saveTimetableToFirestore } from './firebase-config.js';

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
      // ✅ Happy path: user has data → go directly to dashboard
      initDashboard(appRoot, savedState);
      registerSW();

      // ✨ Silently re-sync to Firestore in the background.
      // This migrates existing users to the new sections-based architecture
      // automatically on their next app load — no user action required.
      const cachedToken = localStorage.getItem('fcm_token');
      if (cachedToken && savedState.selectedSection) {
        saveTimetableToFirestore(
          cachedToken,
          savedState.selectedSection,
          savedState.timetable,
          savedState.chosenSubjects,
          localStorage.getItem('user_name')  // preserve stored name on re-sync
        ).catch(e => console.warn('[THWIP] Background Firestore re-sync failed:', e));
      }

      return;
    }
    // Data flag was set but JSON is corrupt/missing — fall through to re-upload
    localStorage.removeItem('hasCompletedOnboarding');
  }

  // ── Guard #2: First-time user → full onboarding ──
  if (!hasOnboarded) {
    initOnboarding(appRoot, async ({ selectedSection } = {}) => {
      const restored = restoreState();
      if (restored && restored.timetable.length > 0) {
        restored.selectedSection = selectedSection || restored.selectedSection;
        initDashboard(appRoot, restored);
      } else {
        // Finished onboarding but no XLSX yet — show Upload tab
        initDashboard(appRoot, {
          timetable: [],
          sections:  KNOWN_SECTIONS.map(s => s.trim()),
          selectedSection: selectedSection || null,
          activeTab: 'upload',
        });
        renderToast(
          'One last thing! 📂',
          'Upload your timetable .xlsx on the Upload tab to activate reminders.',
          '🕷️',
          7000
        );
      }
    });

  } else {
    // ── Guard #3: Onboarded before, but timetable not found (cleared or never uploaded) ──
    const section = localStorage.getItem('selected_section');
    initDashboard(appRoot, {
      timetable: [],
      sections:  KNOWN_SECTIONS.map(s => s.trim()),
      selectedSection: section || null,
      activeTab: 'upload',
    });
    renderToast(
      'Welcome back! 📂',
      'Looks like your timetable needs reloading — drop the .xlsx on the Upload tab.',
      '🕷️',
      6000
    );
  }

  registerSW();
}

async function registerSW() {
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      reg.update();
      console.log('[THWIP] SW registered:', reg.scope);
    } catch (e) {
      console.warn('[THWIP] SW registration failed:', e);
    }
  }
}

/* ── Restore persisted state from localStorage ── */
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

    // Normalise section names — trim trailing spaces present in the raw XLSX data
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

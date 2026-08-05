/**
 * App Orchestrator — main entry point
 *
 * Flow:
 *  First run  → Onboarding (Welcome → How It Works → Pick Class → Install → Notifs)
 *                → Dashboard (with selected section pre-loaded)
 *  Return visit → Dashboard directly (restores section + timetable from localStorage)
 */

import { initOnboarding } from './onboarding.js';
import { initDashboard }   from './dashboard.js';
import { initToasts, renderToast } from './notifications.js';
import { parseXLSX, KNOWN_SECTIONS } from './xlsx-parser.js';

const appRoot = document.getElementById('app-root');

/* ── Boot ── */
async function boot() {
  initToasts();

  const hasOnboarded = localStorage.getItem('pwa_onboarded') === 'true';
  const savedState   = restoreState();

  if (!hasOnboarded) {
    /* ── First run: run full onboarding ── */
    initOnboarding(appRoot, async ({ selectedSection } = {}) => {
      // After onboarding, auto-load the timetable for the chosen section
      // Try saved timetable first (might already be loaded from upload)
      const restored = restoreState();
      if (restored && restored.timetable.length > 0) {
        restored.selectedSection = selectedSection || restored.selectedSection;
        initDashboard(appRoot, restored);
      } else {
        // No timetable uploaded yet — show dashboard with Upload tab focused
        // and the section already pre-selected so it's ready to go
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
    /* ── Return visit: skip onboarding ── */
    if (savedState && savedState.timetable.length > 0) {
      initDashboard(appRoot, savedState);
    } else {
      // Onboarded but no timetable saved
      const section = localStorage.getItem('selected_section');
      initDashboard(appRoot, {
        timetable: [],
        sections:  KNOWN_SECTIONS.map(s => s.trim()),
        selectedSection: section || null,
        activeTab: 'upload',
      });
    }
  }

  /* ── Register Service Worker ── */
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      console.log('[THWIP] SW registered:', reg.scope);
    } catch (e) {
      console.warn('[THWIP] SW registration failed:', e);
    }
  }
}

/* ── Restore persisted state from localStorage ── */
function restoreState() {
  try {
    const ttRaw  = localStorage.getItem('timetable_data');
    const secRaw = localStorage.getItem('timetable_sections');
    const selSec = localStorage.getItem('selected_section');

    if (!ttRaw || !secRaw) return null;

    const timetable = JSON.parse(ttRaw);
    const sections  = JSON.parse(secRaw);

    // Normalise section names (trim trailing spaces that exist in the XLSX)
    const normSections = sections.map(s => s.trim());
    const normSel = selSec ? selSec.trim() : null;

    return {
      timetable,
      sections: normSections,
      selectedSection: normSel && normSections.some(s => s === normSel || s.startsWith(normSel))
        ? normSel
        : normSections[0] || null,
      activeTab: 'today',
    };
  } catch (e) {
    console.warn('[THWIP] State restore failed:', e);
    return null;
  }
}

boot();

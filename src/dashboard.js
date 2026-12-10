/**
 * ComicDashboard Component
 * Main dashboard rendered in comic panel grid layout.
 * Panels: Clock | Next-Up Hero | Today's Missions | Upload | Week View
 */

import { renderSprite, transitionSprite, ALL_SPRITES } from './sprite.js';
import { getTodayReminders, getWeekReminders, detectSubjectsForSection } from './xlsx-parser.js';
import { scheduleAll, getNextReminder, isPast, isOngoing, renderToast, isVacationMode } from './notifications.js';
import { requestFCMToken, saveTimetableToFirestore, initForegroundMessages, updateCommunityNotifsPreference, isCommunityNotifsEnabled } from './firebase-config.js';
import { playNavigationSound, isNavSoundMuted } from './sound.js';
import { renderVaultTab, wireVaultEvents, resetVaultState, inferBatchFromSection, VAULT_DATA } from './vault.js';
import { mountAuthCard } from './auth-ui.js';
import { mountCommunityFeed } from './community-ui.js';
import { mountClassroomFeed } from './classroom-ui.js';
import { getCachedAssignments } from './classroom.js';

const DAY_NAMES  = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT  = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

/* State */
let state = {
  timetable: [],
  sections: [],
  selectedSection: null,
  chosenSubjects: null,   // null = show all; array of strings = show only those
  activeTab: 'today',    // 'today' | 'week' | 'upload' | 'vault' | 'profile' | 'community' | 'tasks'
};

let clockInterval = null;
let dashContainer = null;

/* ── Entry point ── */

export function initDashboard(container, appState) {
  dashContainer = container;
  if (appState) {
    state.timetable       = appState.timetable       || [];
    state.sections        = appState.sections        || [];
    state.selectedSection = appState.selectedSection || state.sections[0] || null;
    state.chosenSubjects  = appState.chosenSubjects  || null;
    state.activeTab       = appState.activeTab       || 'today';
  }
  render();
  // Schedule today's reminders
  if (state.selectedSection) {
    const todayR = getTodayReminders(state.timetable, state.selectedSection);
    scheduleAll(todayR);
  }
  // Listen for reminder fired event
  window.addEventListener('reminder-fired', (e) => {
    updateNextUp();
  });

  // Listen for token refresh requests from the service worker (pushsubscriptionchange)
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', async (event) => {
      if (event.data?.type === 'REFRESH_FCM_TOKEN') {
        console.log('[THWIP] SW requested FCM token refresh.');
        try {
          const newToken = await requestFCMToken();
          console.log('[THWIP] Token refreshed via SW message:', newToken?.slice(0, 16) + '…');
        } catch (err) {
          console.warn('[THWIP] Token refresh from SW message failed:', err);
        }
      }
    });
  }
}

export function updateDashboardState(newState) {
  Object.assign(state, newState);
  if (state.selectedSection) {
    const todayR = getTodayReminders(state.timetable, state.selectedSection);
    scheduleAll(todayR);
  }
  render();
}

/* ── Full Render ── */

function render() {
  if (!dashContainer) return;

  const today = new Date();
  const todayAllR = state.selectedSection
    ? getTodayReminders(state.timetable, state.selectedSection)
    : [];
  const todayR = filterSubjects(todayAllR);
  const nextUp = getNextReminder(todayR);

  dashContainer.innerHTML = `
    <div id="dashboard-screen" class="screen active halftone-bg" style="flex-direction:column;min-height:100dvh;background:var(--paper);">

      <!-- ── TOP STRIP: Title ── -->
      <div class="dash-header-v2" style="padding-bottom:10px;">
        <div style="display:flex;flex-direction:column;justify-content:center;">
          <div class="dash-title-v2">SPIDER-SENSE ⚡</div>
          <div class="font-comic" style="font-size:0.58rem;color:rgba(255,255,255,0.5);font-weight:700;letter-spacing:0.1em;text-transform:uppercase;">YOUR FRIENDLY NEIGHBOURHOOD PLANNER</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <div id="notif-icon" class="header-action-btn" title="Notifications" aria-label="Notifications">🔔</div>
          <div id="settings-icon" class="header-action-btn" title="Settings &amp; Profile" aria-label="Settings &amp; Profile">⚙️</div>
        </div>
      </div>

      <!-- ── SECTION SELECTOR ── -->
      ${renderSectionSelector()}

      <!-- ── TAB SWITCHER ── -->
      ${renderTabs()}

      <!-- ── MAIN CONTENT (swapped by tab) ── -->
      <div id="tab-content" style="flex:1;display:flex;flex-direction:column;${state.activeTab === 'community' ? '' : 'gap:var(--panel-gap);padding:var(--panel-gap);'}padding-bottom:calc(85px + env(safe-area-inset-bottom, 0px));background:var(--ink);">
        ${renderTabContent(state.activeTab, todayR, nextUp)}
      </div>

      <!-- ── BOTTOM NAV ── -->
      ${renderNav()}

    </div>
  `;

  // Clean up any leftover body-injected nav from previous version
  const oldNav = document.getElementById('ios-nav-root');
  if (oldNav) oldNav.remove();

  // Wire events
  wireEvents();

  // Start clock
  if (clockInterval) clearInterval(clockInterval);
  updateClock();
  clockInterval = setInterval(updateClock, 30000);

  // Render mascot sprite across all mascot zones
  dashContainer.querySelectorAll('.mascot-zone').forEach(mascotZone => {
    if (mascotZone.children.length === 0) {
      const spriteToRender = mascotZone.dataset.sprite || ALL_SPRITES;
      const animToUse      = mascotZone.dataset.anim   || 'animate-float';
      renderSprite(mascotZone, spriteToRender, { anim: animToUse });
    }
  });

  // Dynamic spiderwebs & animated crawling spiders on bottom nav
  initNavSpiderWeb();

  // Unified Weekend / Vacation Cinema Lifecycle
  const scenes = getCinemaScenes(today);
  if (state.activeTab === 'today' && isCinemaMode(today)) {
    if (weekendIndex === -1 || weekendIndex >= scenes.length) {
      weekendIndex = Math.floor(Math.random() * scenes.length);
    }
    const activeScene = scenes[weekendIndex];
    if (activeScene && activeScene.type === 'art') {
      setTimeout(() => {
        initLivingAtmosphere(activeScene.mood);
      }, 60);
    } else {
      stopLivingAtmosphere();
      const vid = dashContainer.querySelector('.cinema-screen video');
      if (vid) {
        vid.muted = true;
        vid.playsInline = true;
        vid.play().catch(() => {});
      }
    }
    startWeekendAutoRotate();
  } else {
    stopLivingAtmosphere();
    stopWeekendAutoRotate();
  }

  // Fire first-visit toast tip for this tab (no-op if already seen)
  maybeShowTabTip(state.activeTab);
}

/* ── Subject filter (respects chosen_subjects + elective choice groups) ── */
function filterSubjects(reminders) {
  if (!state.chosenSubjects || state.chosenSubjects.length === 0) return reminders;
  return reminders.filter(r => {
    if (r.choices && r.choices.length > 1) {
      // Elective slot — if the user explicitly picked one, include only that one.
      // If no choice was made (neither selected), exclude the entire slot.
      return r.choices.some(c => state.chosenSubjects.includes(c));
    }
    return state.chosenSubjects.includes(r.subject);
  });
}

/**
 * Resolve the display subject for a reminder.
 * For elective slots (r.choices[]), return the subject the student actually chose,
 * not the default first segment stored in r.subject.
 * E.g. student chose "ADS" but r.subject = "AD&ST" → return "ADS".
 */
function resolveSubject(r) {
  if (r.choices && r.choices.length > 1 && state.chosenSubjects && state.chosenSubjects.length > 0) {
    const picked = r.choices.find(c => state.chosenSubjects.includes(c));
    if (picked) return picked;
  }
  return r.subject;
}

/**
 * Returns the specific segment of the raw cell that corresponds to the chosen subject,
 * so users don't see the entire raw string (with other electives) if they've made a choice.
 */
function resolveDisplayText(r) {
  if (r.choices && r.choices.length > 1 && state.chosenSubjects && state.chosenSubjects.length > 0 && r.rawCell) {
    const picked = r.choices.find(c => state.chosenSubjects.includes(c));
    if (picked) {
      const segments = r.rawCell.split('/').map(s => s.trim()).filter(Boolean);
      // Find the segment containing the picked subject name
      const match = segments.find(seg => seg.toUpperCase().includes(picked.toUpperCase()));
      if (match) return match;
    }
  }
  return r.rawCell || r.subject;
}

/* ── Section Selector ── */
function renderSectionSelector() {
  if (state.sections.length === 0) return '';
  return `
    <div style="background:var(--ink);border-bottom:3px solid var(--ink);padding:8px 14px 12px;display:flex;align-items:center;justify-content:space-between;gap:10px;">
      <span class="font-bangers" style="font-size:0.78rem;color:rgba(255,255,255,0.5);white-space:nowrap;letter-spacing:0.08em;">YOUR SECTION</span>
      <select class="dash-section-pill" id="section-select">
        <option value="">-- SELECT --</option>
        ${state.sections.map(s => `
          <option value="${s}" ${s === state.selectedSection ? 'selected' : ''}>${s}</option>
        `).join('')}
      </select>
    </div>
  `;
}


/* ── Tabs (top strip — hidden, nav bar is primary) ── */
function renderTabs() {
  return '';
}

/* ── Tab Superpower Guides (1-time onboarding feature tour) ── */
const TAB_GUIDES = {
  today: {
    title: 'TODAY: LIVE RADAR ⚡',
    msg: 'Your daily command center — tracks live class countdowns, lecture room numbers, and 10-minute alert reminders.',
    icon: '⚡'
  },
  week: {
    title: 'WEEK: FULL TIMETABLE 📅',
    msg: 'Your complete weekly schedule — Monday to Friday lecture timings, classroom locations, and lab practicals.',
    icon: '📅'
  },
  vault: {
    title: 'VAULT: STUDY ARCHIVE 📚',
    msg: 'Offline academic library — access semester PYQs, lecture notes, lab manuals, and syllabus anytime.',
    icon: '📚'
  },
  community: {
    title: 'COMMUNITY: CAMPUS WEB 🕸️',
    msg: 'BMU Underground lounge — connect with campus peers, share anonymous posts, memes, and college buzz.',
    icon: '🕸️'
  },
  tasks: {
    title: 'TASKS: MISSION HUB 📋',
    msg: 'Google Classroom sync — tracks all your assignments and deadlines with AI-assisted step-by-step checklists.',
    icon: '📋'
  },
  upload: {
    title: 'SETTINGS: HERO HQ ⚙️',
    msg: 'Hero HQ — switch your timetable section, toggle elective subjects, adjust alert sounds, and manage notifications.',
    icon: '⚙️'
  },
  profile: {
    title: 'SETTINGS: HERO HQ ⚙️',
    msg: 'Hero HQ — switch your timetable section, toggle elective subjects, adjust alert sounds, and manage notifications.',
    icon: '⚙️'
  }
};

let tabTipTimeout = null;

function maybeShowTabTip(tab, force = false) {
  const normTab = (tab === 'profile') ? 'upload' : tab;
  const guide = TAB_GUIDES[tab] || TAB_GUIDES[normTab];
  if (!guide) return;

  // Unless explicitly forced (e.g. via "Replay Tour" in Settings),
  // only show if the onboarding tour is active and this tab hasn't been seen yet.
  if (!force) {
    if (localStorage.getItem('tab_tour_active') !== 'true') return;
    if (localStorage.getItem(`tab_guide_seen_${normTab}`) === 'true') return;
  }

  // Mark as permanently seen in localStorage so it NEVER recurs on app reopen
  localStorage.setItem(`tab_guide_seen_${normTab}`, 'true');

  // If all main tabs have now been seen, complete and deactivate the tour
  const mainTabs = ['today', 'week', 'vault', 'community', 'tasks', 'upload'];
  if (mainTabs.every(t => localStorage.getItem(`tab_guide_seen_${t}`) === 'true')) {
    localStorage.removeItem('tab_tour_active');
  }

  if (tabTipTimeout) clearTimeout(tabTipTimeout);
  tabTipTimeout = setTimeout(() => {
    // Clear any previous active tab-tip toasts so they don't pile up on tab switches
    document.querySelectorAll('.toast[data-toast-type="tab-tip"]').forEach(t => {
      t.classList.add('hiding');
      setTimeout(() => t.remove(), 250);
    });
    const toast = renderToast(guide.title, guide.msg, guide.icon, 5500);
    if (toast) toast.dataset.toastType = 'tab-tip';
  }, 350);
}

/* ── Tab Content ── */
function renderTabContent(tab, todayR, nextUp) {
  if (tab === 'today')                       return renderTodayTab(todayR, nextUp);
  if (tab === 'week')                        return renderWeekTab();
  if (tab === 'vault')                       return renderVaultTab(state.selectedSection);
  if (tab === 'upload' || tab === 'profile') return renderSettingsTab();
  if (tab === 'community')                   return `<div id="community-mount" style="flex:1;display:flex;flex-direction:column;"></div>`;
  if (tab === 'tasks')                       return `<div id="classroom-mount" style="flex:1;display:flex;flex-direction:column;"></div>`;
  return '';
}



/* ── Hero Hotline (social links) ── */
function renderHeroHotline() {
  return `
    <div class="panel panel-paper" style="padding:14px;margin-top:2px;">
      <div class="caption-box" style="font-size:0.65rem;margin-bottom:10px;background:var(--red);color:#fff;">HERO HOTLINE 🕸️</div>
      <div class="font-comic" style="font-size:0.78rem;line-height:1.5;margin-bottom:12px;color:var(--ink-mid);font-weight:700;">
        Got feedback, a missing section, or spotted a glitch in the Spider-Verse? Web-sling a message!
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <a href="https://wa.me/917985046769" target="_blank" rel="noopener noreferrer"
           class="btn-comic" style="font-size:0.72rem;padding:9px 4px;text-align:center;text-decoration:none;background:#25D366;color:#fff;">
          💬 Web-Line (WA)
        </a>
        <a href="https://www.linkedin.com/in/sujal-jaiswal-857414339/" target="_blank" rel="noopener noreferrer"
           class="btn-comic blue" style="font-size:0.72rem;padding:9px 4px;text-align:center;text-decoration:none;">
          💼 Developer HQ
        </a>
        <a href="https://www.instagram.com/im_sujal16/" target="_blank" rel="noopener noreferrer"
           class="btn-comic red" style="font-size:0.72rem;padding:9px 4px;text-align:center;text-decoration:none;">
          📸 Spider-Cam
        </a>
        <a href="mailto:jaiswalsujal51@gmail.com"
           class="btn-comic" style="font-size:0.72rem;padding:9px 4px;text-align:center;text-decoration:none;background:var(--yellow);color:var(--ink);">
          ✉️ Spider-Mail
        </a>
      </div>
    </div>
  `;
}

/* ══════════════════════════════════════════════════════════
   WEEKEND CINEMATIC LIVING HERO ENGINE (UNIFIED PLAYLIST)
   ══════════════════════════════════════════════════════════ */
let weekendIndex = -1;
let livingCanvasAnimId = null;
let livingParticles = [];
let weekendAutoRotateTimer = null;

function playThwipSound() {
  if (isNavSoundMuted()) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const bufferSize = Math.floor(ctx.sampleRate * 0.12);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
    }
    const whiteNoise = ctx.createBufferSource();
    whiteNoise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3400, now);
    filter.frequency.exponentialRampToValueAtTime(450, now + 0.12);
    filter.Q.value = 3.2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.12);
    whiteNoise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    whiteNoise.start(now);
  } catch (e) {}
}

function stopLivingAtmosphere() {
  if (livingCanvasAnimId) {
    cancelAnimationFrame(livingCanvasAnimId);
    livingCanvasAnimId = null;
  }
}

function stopWeekendAutoRotate() {
  if (weekendAutoRotateTimer) {
    clearTimeout(weekendAutoRotateTimer);
    weekendAutoRotateTimer = null;
  }
}

function isCinemaMode(now = new Date()) {
  return now.getDay() === 0 || now.getDay() === 6
    || isVacationMode(now)
    || !!window.__FORCE_WEEKEND__
    || window.location.hash.includes('weekend');
}

function startWeekendAutoRotate() {
  stopWeekendAutoRotate();
  weekendAutoRotateTimer = setTimeout(() => {
    if (state.activeTab === 'today' && isCinemaMode()) {
      advanceWeekendScene(false);
    }
  }, 10000); // Automatically rotates scene every 10 seconds
}

function advanceWeekendScene(withSound = false) {
  if (withSound) playThwipSound();
  const scenes = getCinemaScenes();
  weekendIndex = (weekendIndex + 1) % scenes.length;
  updateWeekendCardInPlace();
  startWeekendAutoRotate();
}

function updateWeekendCardInPlace() {
  const card = document.getElementById('cinema-weekend-card');
  if (!card) return;
  const scenes = getCinemaScenes();
  const scene = scenes[weekendIndex % scenes.length];
  if (!scene) return;

  stopLivingAtmosphere();

  card.innerHTML = `
    <div class="cinema-screen">
      ${scene.type === 'art' ? `
        <div class="living-art-layer">
          <img class="living-art-img" src="${scene.art}" style="object-position: ${scene.artPos || 'center center'};" alt="Spider-Man Living Art" />
          <canvas id="living-canvas" class="living-canvas"></canvas>
          <div class="sunbeam-glow"></div>
        </div>
      ` : `
        <video class="cinema-video-bg" src="${scene.video}" autoplay loop muted playsinline></video>
      `}
      <div class="cinema-overlay"></div>

      <div class="cinema-header">
        <div class="cinema-badge">${scene.badge}</div>
        <div class="cinema-scene-indicator">
          <span class="live-dot"></span> LIVE MOMENT
        </div>
      </div>
    </div>

    <div class="cinema-dialogue-stage">
      <div class="cinema-glass-bubble">
        <span class="cinema-title-tag">${scene.burst}</span>
        <p class="cinema-speech-text">${scene.text}</p>
      </div>
    </div>
  `;

  if (scene.type === 'art') {
    setTimeout(() => {
      initLivingAtmosphere(scene.mood);
    }, 50);
  } else {
    const vid = card.querySelector('video');
    if (vid) {
      vid.muted = true;
      vid.playsInline = true;
      vid.play().catch(() => {});
    }
  }
}

function initLivingAtmosphere(mood) {
  stopLivingAtmosphere();
  const canvas = document.getElementById('living-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width || 360;
  canvas.height = rect.height || 490;

  livingParticles = [];
  const count = (mood === 'park' || mood === 'flower') ? 26 : 28;
  for (let i = 0; i < count; i++) {
    let pType = 'mote';
    if (mood === 'park') pType = 'leaf';
    else if (mood === 'rooftop' || mood === 'sunset') pType = 'spark';
    else if (mood === 'flower') pType = 'petal';
    else if (mood === 'water') pType = 'shimmer';
    else if (mood === 'night') pType = 'star';

    livingParticles.push({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      size: Math.random() * 4.5 + 2,
      vx: (Math.random() - 0.5) * 0.8 - (pType === 'leaf' || pType === 'petal' ? 0.7 : 0),
      vy: (pType === 'leaf' || pType === 'petal') ? Math.random() * 1.3 + 0.6 : (Math.random() - 0.7) * 1.1,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.06,
      alpha: Math.random() * 0.6 + 0.35,
      type: pType
    });
  }

  function loop() {
    livingCanvasAnimId = requestAnimationFrame(loop);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (let p of livingParticles) {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;

      if (p.y > canvas.height + 20) p.y = -20;
      if (p.y < -20) p.y = canvas.height + 20;
      if (p.x > canvas.width + 20) p.x = -20;
      if (p.x < -20) p.x = canvas.width + 20;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = p.alpha;

      if (p.type === 'leaf') {
        ctx.fillStyle = '#65b531';
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 1.5, p.size * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#3e701a';
        ctx.lineWidth = 0.6;
        ctx.stroke();
      } else if (p.type === 'petal') {
        ctx.fillStyle = '#ff77aa';
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 1.4, p.size * 0.8, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'spark') {
        ctx.fillStyle = '#ffbb33';
        ctx.shadowColor = '#ff8800';
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'shimmer') {
        ctx.fillStyle = '#77eeff';
        ctx.shadowColor = '#00ccff';
        ctx.shadowBlur = 5;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.7, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'star') {
        ctx.fillStyle = '#cc88ff';
        ctx.shadowColor = '#9944ff';
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.7, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = '#ffffff';
        ctx.shadowBlur = 3;
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
  loop();
}

const WEEKEND_SCENES = [
  // ── Original 12 Weekend Dialogues (100% Preserved) ──
  {
    badge: "FRESH START",
    burst: "BRAND NEW DAY!",
    text: "Every morning is a chance to start fresh, hero. No matter how heavy the weight felt yesterday, take a deep breath today — you've got this. 🌅 🕸️",
    type: "art",
    mood: "morning",
    art: "./assets/weekend/spidey_sunrise_swing.jpg",
    artPos: "center 42%",
    era: "Brand New Day Comic Arc"
  },
  {
    badge: "RISE AGAIN",
    burst: "KEEP GOING!",
    text: "Peter Parker gets knocked down a thousand times, but he always gets back up. Use today to rest, recharge, and prepare to face tomorrow with a smile! ❤️ 🕷️",
    type: "video",
    mood: "rooftop",
    video: "./assets/weekend/spidey_90s_animated.mp4",
    era: "Classic Peter Parker Lore"
  },
  {
    badge: "HEART OF GOLD",
    burst: "AUNT MAY'S HOPE",
    text: "No matter how tough life gets, Aunt May always taught us that kindness and hope win in the end. Take it easy today, you're doing amazing! ☕ ❤️",
    type: "art",
    mood: "morning",
    art: "./assets/weekend/spidey_arch_stroll.jpg",
    artPos: "center 88%",
    era: "Aunt May's Wisdom"
  },
  {
    badge: "ROOFTOP REFLECTION",
    burst: "HERO'S HEART",
    text: "Looking out over the city lights at night... even when you feel alone in the struggle, remember there's a hero inside you fighting for your dreams. ✨ 🌆",
    type: "video",
    mood: "night",
    video: "./assets/weekend/miles_gwen_night.mp4",
    era: "Spider-Man PS4 / Comic"
  },
  {
    badge: "STAY STRONG",
    burst: "NEVER GIVE UP!",
    text: "Some days are heavy, but every sunset brings the promise of a Brand New Day. Rest your suit today, champ — you've earned every second of it! 🕸️ 🌅",
    type: "video",
    mood: "rooftop",
    video: "./assets/weekend/tasm_bridge.mp4",
    era: "Peter Parker Motivation"
  },
  {
    badge: "HERO REST DAY",
    burst: "WEEKEND!!",
    text: "No classes today, hero! Aunt May is making hot pancakes 🥞 — go catch some Z's or stop a bank heist! Your call. 🕷️",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_tree_rest.jpg",
    artPos: "70% 92%",
    era: "Classic Spidey Humor"
  },
  {
    badge: "SPIDEY TIME",
    burst: "THWIP!",
    text: "Zero lectures scheduled today! Time to web-sling through Queens, grab a slice of pizza 🍕, and hang out with Ned!",
    type: "video",
    mood: "morning",
    video: "./assets/weekend/miles_leap_of_faith.mp4",
    era: "MCU Peter & Ned"
  },
  {
    badge: "NO LECTURES",
    burst: "ALL CLEAR!",
    text: "With great weekends comes great responsibility to sleep in! 😴 J. Jonah Jameson isn't asking for photos today!",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_tree_rest.jpg",
    artPos: "70% 92%",
    era: "Daily Bugle Reference"
  },
  {
    badge: "STANDBY MODE",
    burst: "CHILL OUT!",
    text: "Spider-Sense is on Standby Mode! 🍕 Sit back on a rooftop, enjoy the sunset, and recharge your web-shooters! 🕸️ ✨",
    type: "video",
    mood: "rooftop",
    video: "./assets/weekend/spidey_gargoyle_sunset.mp4",
    era: "Rooftop Chill"
  },
  {
    badge: "FREE TIME",
    burst: "POW!",
    text: "No pop quizzes, no professor lectures! 📚 Even Spider-Man takes a break from saving the city on weekends!",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_arch_stroll.jpg",
    artPos: "center 88%",
    era: "College Spidey Life"
  },
  {
    badge: "RELAX MODE",
    burst: "NO ALERTS!",
    text: "Spider-Sense detects 0% homework and 100% relaxation vibes! Go catch up on sleep and comic books, hero! 🕸️ 💤",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_tree_rest.jpg",
    artPos: "70% 92%",
    era: "Comic Geek Vibe"
  },
  {
    badge: "ZERO ALARMS",
    burst: "SWEET DREAMS!",
    text: "No 9 AM attendance alarm today! 💤 Remember: even Peter Parker needs to rest his web-shooters once in a while!",
    type: "video",
    mood: "night",
    video: "./assets/weekend/miles_gwen_night.mp4",
    era: "Weekend Lie-in"
  },

  // ── Brand New Spider-Man Lore Dialogues (11 Total) ──
  {
    badge: "JOE'S PIZZA",
    burst: "PIZZA TIME! 🍕",
    text: "Pizza time! Joe's Pizza is 8 blocks away and there's a 29-minute guarantee. Kick back, hero — you're strictly off the clock today! 🍕 📦",
    type: "video",
    mood: "rooftop",
    video: "./assets/weekend/spidey_90s_animated.mp4",
    era: "Raimi / Spider-Man 2"
  },
  {
    badge: "UNCLE BEN'S RULE",
    burst: "BEN'S WISDOM",
    text: "Uncle Ben always said, 'With great power comes great responsibility.' But even Uncle Ben would tell you to sleep in and finish Aunt May's wheatcakes! 🥞 ✨",
    type: "art",
    mood: "morning",
    art: "./assets/weekend/spidey_tree_rest.jpg",
    artPos: "70% 92%",
    era: "Classic Uncle Ben"
  },
  {
    badge: "SUNDAY STRUT",
    burst: "RAINDROPS! 🎶",
    text: "Raindrops keep fallin' on my head... 🎶 Strutting down Broadway with an ice cream cone and zero attendance stress. Today is completely yours! 🍦 🕶️",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_arch_stroll.jpg",
    artPos: "center 88%",
    era: "Raimi Spider-Man 2 Strut"
  },
  {
    badge: "SUIT AI ONLINE",
    burst: "KAREN'S PROTOCOL",
    text: "Hey Karen, what's on the timetable today? 'Zero classes detected, Peter. Initiating Extreme Nap Protocol.' Copy that, suit lady! 🛋️ 😴",
    type: "art",
    mood: "morning",
    art: "./assets/weekend/spidey_sunrise_swing.jpg",
    artPos: "center 42%",
    era: "MCU Homecoming Suit AI"
  },
  {
    badge: "LEAP OF FAITH",
    burst: "WHAT'S UP DANGER",
    text: "When will I know I'm ready? You won't. It's a leap of faith. But today, the only leap you need to take is onto the couch with a bucket of popcorn! 🍿 👟",
    type: "video",
    mood: "night",
    video: "./assets/weekend/miles_leap_of_faith.mp4",
    era: "Into the Spider-Verse"
  },
  {
    badge: "SPIDER-VERSE NIGHT",
    burst: "TWO SPIDEYS 🌆",
    text: "Miles & Gwen sitting upside-down looking at the skyline: 'In every universe, the hero needs a Sunday reset.' Let the world wait today! 🌌 🕸️",
    type: "video",
    mood: "night",
    video: "./assets/weekend/miles_gwen_night.mp4",
    era: "Across the Spider-Verse"
  },
  {
    badge: "STARK ADVICE",
    burst: "STAY GROUNDED",
    text: "Mr. Stark told me to stay grounded and be a friendly neighbourhood Spider-Man. Staying in bed until noon is about as grounded as it gets! 🛏️ ⚡",
    type: "art",
    mood: "rooftop",
    art: "./assets/weekend/spidey_rooftop_sunset.jpg",
    artPos: "38% 65%",
    era: "MCU Tony Stark & Peter"
  },
  {
    badge: "TASM ROOFTOP",
    burst: "JUST PETER 🌳",
    text: "You're Spider-Man, and you love it! But today, you're just Peter Parker taking a well-deserved breather under the trees with a kite in the wind. 🪁 🌳",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_tree_rest.jpg",
    artPos: "70% 92%",
    era: "TASM Garfield Era"
  },
  {
    badge: "HAPPY HOGAN",
    burst: "DON'T DO IT! 📱",
    text: "Happy Hogan is calling: 'Kid, don't do anything I would do, and definitely don't do anything I wouldn't do. Just enjoy your weekend.' 📱 🍕",
    type: "video",
    mood: "rooftop",
    video: "./assets/weekend/tasm_bridge.mp4",
    era: "MCU Happy Hogan"
  },
  {
    badge: "JACKPOT!",
    burst: "FACE IT, TIGER! 🎰",
    text: "Face it, Tiger... you just hit the jackpot! 🎰 48 hours of pure freedom, zero professors, and unlimited video games. Go live it up!",
    type: "video",
    mood: "rooftop",
    video: "./assets/weekend/spidey_90s_animated.mp4",
    era: "Mary Jane Classic Line"
  },
  {
    badge: "TRUE BELIEVER",
    burst: "EXCELSIOR! 💥",
    text: "Excelsior! Even the greatest web-slingers need to hang up the mask and let the web-fluid recharge. Have an epic weekend, True Believer! 💥 ✨",
    type: "art",
    mood: "morning",
    art: "./assets/weekend/spidey_sunrise_swing.jpg",
    artPos: "center 42%",
    era: "Stan Lee Marvel Tribute"
  },
  {
    badge: "SUNSET PATROL",
    burst: "CITY WATCH! 🌆",
    text: "Perched high above the skyline watching the sunset paint the clouds. No alerts, no ringing phones — just pure peace from the highest ledge in town. 🌆 🏙️",
    type: "video",
    mood: "rooftop",
    video: "./assets/weekend/spidey_gargoyle_sunset.mp4",
    era: "Pixel Sunset Skyline"
  },
  {
    badge: "THE NEXT SPIDEY",
    burst: "WEAR THE MASK 🕷️",
    text: "Miles looking into the glass case: 'Anyone can wear the mask. You could wear the mask.' Tomorrow we take on the world, but today we rest up, hero! 🕸️ ✨",
    type: "video",
    mood: "night",
    video: "./assets/weekend/miles_suit_reflection.mp4",
    era: "Into the Spider-Verse Suit"
  },

  // ── 24 Brand-New Spider-Man Living Art Cinemagraphs ──
  {
    badge: "CHILL PATROL",
    burst: "SCROLLING SPIDEY 📱",
    text: "Zero distress calls on the police scanner and Aunt May just sent a funny cat meme. 📱 ☕ Sit back, kick your legs over the ledge, and enjoy the morning scroll!",
    type: "art",
    mood: "rooftop",
    art: "./assets/weekend/spidey_phone_chill.jpg",
    artPos: "center 52%",
    era: "Modern Peter Parker"
  },
  {
    badge: "GREATEST MOMENT",
    burst: "CAREFUL, HE'S A HERO! 🚆",
    text: "You held the train of this week together with sheer willpower and web-lines. 🚆 🕸️ Time to let the city carry you for a change — rest up, champion!",
    type: "art",
    mood: "morning",
    art: "./assets/weekend/spidey_train_hero.jpg",
    artPos: "center 45%",
    era: "Raimi Spider-Man 2 Classic"
  },
  {
    badge: "DAILY BUGLE",
    burst: "HEADLINE: HERO RESTS! 📰",
    text: "Jonah Jameson wrote: 'SPIDER-MAN TAKES THE DAY OFF!' 📰 For once, Jameson got something right. Coffee in hand, feet up, enjoying the weekend headlines.",
    type: "art",
    mood: "morning",
    art: "./assets/weekend/spidey_paper_read.jpg",
    artPos: "72% 65%",
    era: "Classic Bugle Days"
  },
  {
    badge: "WEB HAMMOCK",
    burst: "HAMMOCK TIME! 🕸️",
    text: "Engineered with high-tensile web-fluid for maximum nap support between two fire escapes! 😴 ☀️ No alarms, no assignments — just pure weekend hammock bliss.",
    type: "art",
    mood: "rooftop",
    art: "./assets/weekend/spidey_web_hammock.jpg",
    artPos: "center 40%",
    era: "Peter's Web Hacks"
  },
  {
    badge: "RIVER RETREAT",
    burst: "WOODLAND SPLASH 🌊",
    text: "Even spider-suits are 100% waterproof! 🌲 🌊 Dipping into cool river currents far from city traffic. Nature's ultimate hero reset button.",
    type: "art",
    mood: "water",
    art: "./assets/weekend/spidey_river_swim.jpg",
    artPos: "center 45%",
    era: "Nature Chill Vibe"
  },
  {
    badge: "FREELANCE PETER",
    burst: "GOLDEN HOUR SHOT 📸",
    text: "No villain photos today — Peter is just capturing the golden sea breeze on 35mm film! 📷 🌊 Taking your sweet time to see the world's beauty.",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_tree_camera.jpg",
    artPos: "center 40%",
    era: "Bugle Photographer Peter"
  },
  {
    badge: "FLOWER POWER",
    burst: "SPRING MEDITATION 🌸",
    text: "Surrounded by blooming roses and sweet spring breezes. 🌺 🐝 Your Spider-Sense detects zero homework threats within a 5-mile radius. Inhale peace, exhale stress!",
    type: "art",
    mood: "flower",
    art: "./assets/weekend/spidey_flower_garden.jpg",
    artPos: "center 30%",
    era: "Comic Flower Rest"
  },
  {
    badge: "KITE IN THE WIND",
    burst: "SUMMER MEADOW 🪁",
    text: "Watching a lone kite dance in the gentle summer breeze. 🪁 ☁️ Peter Parker knows that the best superpower on a Sunday is doing absolutely nothing at all.",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_kite_field.jpg",
    artPos: "center 82%",
    era: "Meadow Peace"
  },
  {
    badge: "ROOTS & REST",
    burst: "ANCIENT SHADE 🌳",
    text: "Sheltered by the roots of a hundred-year-old tree as the city hums peacefully across the lake. 🍃 🏙️ Today, take deep roots and refill your energy reservoir.",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_ancient_tree.jpg",
    artPos: "center 74%",
    era: "Central Park Sanctuary"
  },
  {
    badge: "SPIDER-VERSE SUNSET",
    burst: "YOU'RE NOT ALONE 🌅",
    text: "Miles & Gwen watching the setting sun together: 'In every universe, the hero finds their rhythm.' 🌇 👟 Breathe easy, hero — tomorrow is another great chapter.",
    type: "art",
    mood: "sunset",
    art: "./assets/weekend/spidey_miles_gwen_sunset.jpg",
    artPos: "center 38%",
    era: "Across the Spider-Verse Sunset"
  },
  {
    badge: "SUNDAY SWING",
    burst: "FIFTH AVENUE BREEZE 🚕",
    text: "Sailing down Fifth Avenue on a single web-line just for the pure thrill of the wind! 🏙️ 🕸️ No villains, no rush — just pure weekend flight!",
    type: "art",
    mood: "morning",
    art: "./assets/weekend/spidey_5th_ave_swing.jpg",
    artPos: "center 35%",
    era: "NYC Classic Swing"
  },
  {
    badge: "NEON METROPOLIS",
    burst: "CYBERPUNK NIGHTS 🌃",
    text: "Diving through glowing neon reflections in the midnight city! 🌌 ⚡ When the sun goes down on the weekend, the city lights turn on a world of adventure.",
    type: "art",
    mood: "night",
    art: "./assets/weekend/spidey_neon_city_night.jpg",
    artPos: "center 40%",
    era: "Spider-Verse Midnight"
  },
  {
    badge: "TOWERING SUNSET",
    burst: "KING OF QUEENS 👑",
    text: "Standing tall above the clouds as golden hour bathes the skyline in warm honey. 🌇 ✨ Look how far you've come this semester — you've got every reason to stand proud!",
    type: "art",
    mood: "sunset",
    art: "./assets/weekend/spidey_spire_sunset.jpg",
    artPos: "center 25%",
    era: "PS4 / PS5 Spidey Sunset"
  },
  {
    badge: "GLASS SKYLINE",
    burst: "WALL-CRAWLER GOLD 🌆",
    text: "Stuck to the 80th floor glass watching the horizon turn amber. 🏙️ 🕸️ The best view in New York is completely free when you've got sticky fingers!",
    type: "art",
    mood: "sunset",
    art: "./assets/weekend/spidey_wall_sunset.jpg",
    artPos: "45% 72%",
    era: "Golden Horizon"
  },
  {
    badge: "ROOFTOP ROOTS",
    burst: "WOODEN TOWER FLIGHT 🕊️",
    text: "Weaving around classic cedar water towers while pigeons flap in the sunset glow. 🕊️ 🌇 Real New York character for a real neighborhood hero!",
    type: "art",
    mood: "sunset",
    art: "./assets/weekend/spidey_water_tower.jpg",
    artPos: "center 30%",
    era: "Classic Marvel Comics 1980s"
  },
  {
    badge: "FREE RIDE",
    burst: "TOP OF THE CAB! 🚖",
    text: "Why pay fare when the roof has the best breeze in Manhattan? 🚖 🕶️ Hitching a slow ride down Broadway with zero schedule to keep!",
    type: "art",
    mood: "morning",
    art: "./assets/weekend/spidey_taxi_roof.jpg",
    artPos: "center 58%",
    era: "Spidey Street Style"
  },
  {
    badge: "FAR FROM HOME",
    burst: "VENICE GETAWAY! 🛶",
    text: "Slingshotting over Venetian canals with the seagulls! 🇮🇹 🍕 Even European vacations can't stop Spider-Man from finding the best gelato in town.",
    type: "art",
    mood: "water",
    art: "./assets/weekend/spidey_venice_canal.jpg",
    artPos: "35% 62%",
    era: "Far From Home Europe Trip"
  },
  {
    badge: "EURO ARCHWAYS",
    burst: "BALANCING ACT 🎪",
    text: "Life is all about balance: study hard during the week, balance on a web-line and chill all weekend! 🎪 ☀️ Enjoy the sunny Italian vistas!",
    type: "art",
    mood: "morning",
    art: "./assets/weekend/spidey_tightrope_arch.jpg",
    artPos: "68% 48%",
    era: "European Vacation"
  },
  {
    badge: "GRATEFUL UNIVERSE",
    burst: "A SIMPLE LIFE 🌾",
    text: "In a universe where the battle is won and Peter sits peacefully on the farmhouse porch. 🌾 🕊️ Sometimes the greatest heroism is enjoying the simple, quiet life.",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_farm_grateful.jpg",
    artPos: "center 35%",
    era: "Bosslogic Grateful Universe"
  },
  {
    badge: "GHIBLI DREAMS",
    burst: "ROLLING MEADOWS 🍃",
    text: "If Hayao Miyazaki drew Spider-Man: sweeping emerald hills, roaring wind, and endless summer skies! 🍃 ☁️ Take flight into a world of pure imagination.",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_ghibli_hills.jpg",
    artPos: "center 30%",
    era: "Ghibli Spider-Man Tribute"
  },
  {
    badge: "SUNBURST SWING",
    burst: "HIGH-FLYING GLORY ☀️",
    text: "Caught right in the blinding brilliance of mid-day sun between glass towers! ☀️ 🏙️ Pure kinetic joy — recharge your spirit with maximum optimism!",
    type: "art",
    mood: "morning",
    art: "./assets/weekend/spidey_sunburst_skyscrapers.jpg",
    artPos: "center 30%",
    era: "Cinematic 8K Spidey"
  },
  {
    badge: "CLOUD WATCHER",
    burst: "DRIFTING CLOUDS ☁️",
    text: "Satchel tossed on a branch, watching giant cotton clouds drift across the azure blue. ☁️ 🌳 Don't rush through life — pause and watch the clouds reshape themselves.",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_cloud_watcher.jpg",
    artPos: "center 40%",
    era: "Anime Chill Spidey"
  },
  {
    badge: "BRAND NEW DAY",
    burst: "THROUGH THE SMOKE 🔥",
    text: "No matter how thick the smoke gets, the spider always rises. 🔥 🕸️ Shake off the dust from this week — you're built stronger than any trial.",
    type: "art",
    mood: "sunset",
    art: "./assets/weekend/spidey_brand_new_day_smoke.jpg",
    artPos: "center 45%",
    era: "Brand New Day Arc"
  },
  {
    badge: "MEADOW SUNSHINE",
    burst: "BUTTERCUP DREAMS 🌼",
    text: "Lenses reflecting drifting summer clouds and golden buttercups. 🌼 ☀️ Spider-Sense is calibrated to pure bliss. Close your eyes and soak up the sunshine, hero!",
    type: "art",
    mood: "park",
    art: "./assets/weekend/spidey_meadow_reflection.jpg",
    artPos: "center 35%",
    era: "Meadow Reflection Close-up"
  }
];

/* ── Winter Break / Christmas / New Year Spider-Man Quotes (active till 15 Jan 2027) ── */
const HOLIDAY_SCENE_QUOTES = [
  {
    badge: "NEW YEAR HORIZON",
    burst: "BRAND NEW YEAR! 🌅",
    text: "You made it through another semester, hero! Every sunrise from Dec to Jan 15 is yours to breathe, recharge, and gear up for a Brand New Year! 🎄🕸️"
  },
  {
    badge: "SEMESTER COMPLETE",
    burst: "MISSION CLEARED! 🎓",
    text: "Even 90s Spider-Man needed a winter breather after battling finals all week! Hang up the web-shooters till Jan 15 — you earned every holiday moment! ❤️🕷️"
  },
  {
    badge: "AUNT MAY'S HEARTH",
    burst: "HOT COCOA TIME! ☕",
    text: "Aunt May's kitchen smells like cinnamon, wheatcakes, and Christmas magic. Kindness, warmth, and zero morning alarms — Happy Holidays, hero! 🎄❤️"
  },
  {
    badge: "CHRISTMAS SKYLINE",
    burst: "FESTIVE NIGHTS! ✨",
    text: "Watching holiday lights shimmer over the skyline at night… you fought hard this semester, champ. Enjoy the Christmas peace — you're never alone in the Spider-Verse! ❄️🌆"
  },
  {
    badge: "SWING INTO 2027",
    burst: "STRONG FINISH! 🎆",
    text: "Crossing the bridge from one semester into a brand new year. Rest your suit till mid-January — big upgrades are waiting before classes return! 🕸️🎆"
  },
  {
    badge: "WINTER BREAK",
    burst: "MERRY CHRISTMAS! 🎅",
    text: "No classes till Jan 15, hero! Aunt May made extra holiday pancakes 🥞 — go sleep till noon or binge your favorite Spider-Verse movies! 🕷️🎄"
  },
  {
    badge: "SPIDEY BELLS",
    burst: "HOLIDAY THWIP! 🔔",
    text: "Spidey Bells are ringing and lectures are cancelled! Time to web-sling with Ned, grab hot pizza 🍕, and celebrate surviving the semester! 🎄"
  },
  {
    badge: "BUGLE SPECIAL",
    burst: "VACATION ALERT! 📰",
    text: "With great semesters comes great winter break! 😴 J. Jonah Jameson can yell at Santa instead — zero attendance stress till Jan 15! 🎅"
  },
  {
    badge: "DECEMBER STANDBY",
    burst: "COZY MODE! 🧣",
    text: "Spider-Sense is on Holiday Standby! 🍕 Wrap up in a warm hoodie on the rooftop, watch the winter sunset, and enjoy Merry Christmas vibes! 🕸️✨"
  },
  {
    badge: "CAMPUS CLOSED",
    burst: "WINTER FREEDOM! ❄️",
    text: "No pop quizzes, no professor lectures, no lab records! 📚 Even your friendly neighborhood Spider-Man clocks out for Christmas & New Year! 🎄"
  },
  {
    badge: "NO CLASS ALERTS",
    burst: "HOLIDAY CHILL! 🎁",
    text: "Spider-Sense scans all timelines till Jan 15: 0% homework and 100% holiday vibes! Unwrap some rest, comic books, and New Year cheer! 🕸️💤"
  },
  {
    badge: "SILENT NIGHT",
    burst: "ZERO ALARMS! 💤",
    text: "No 9 AM lecture alarm on Christmas Eve or New Year's Day! 🎄 Remember: even Peter Parker lets his web-fluid rest over the holidays! ✨"
  },
  {
    badge: "JOE'S HOLIDAY PIE",
    burst: "CHRISTMAS PIZZA! 🍕",
    text: "Holiday Pizza Time! Joe's Pizza stays open with a 29-minute winter guarantee. Semester's done — kick back and celebrate, hero! 🍕🎄"
  },
  {
    badge: "UNCLE BEN'S GIFT",
    burst: "HOLIDAY WISDOM 🕯️",
    text: "Uncle Ben always taught us responsibility — and right now your only responsibility is enjoying Christmas wheatcakes and wishing loved ones well! 🥞🎄"
  },
  {
    badge: "HOLIDAY STRUT",
    burst: "SLEIGH BELLS! 🎶",
    text: "Jingle bells keep ringin' in my head… 🎶 Strutting through December snowfall with zero attendance pressure. Happy Holidays, Spider-Squad! 🕶️❄️"
  },
  {
    badge: "KAREN HOLIDAY AI",
    burst: "FESTIVE PROTOCOL 🎄",
    text: "Hey Karen, when's my next lecture? 'Vacation Mode active till Jan 15, Peter. Initiating Christmas Cookie & New Year Countdown Protocol.' Copy that! 🍪🎆"
  },
  {
    badge: "A VERY SPIDEY XMAS",
    burst: "LEAP INTO BREAK! 🎶",
    text: "Put on \"A Very Spidey Christmas\" and take a leap of faith straight onto the couch with popcorn and cocoa! Merry Christmas, hero! 🍿🎄"
  },
  {
    badge: "NEW YEAR COUNTDOWN",
    burst: "2027 INCOMING! 🎆",
    text: "Miles & Gwen hanging upside-down waiting for the midnight New Year fireworks: 'In every universe, the best upgrade comes right before next sem.' 👀🎇"
  },
  {
    badge: "STARK HOLIDAY MEMO",
    burst: "STAY COZY, KID! ⚡",
    text: "Mr. Stark left a holiday note: 'Great job finishing the sem, kid. Notifications are snoozed till Jan 15 — recharge for the big suit upgrade!' 🛠️🎄"
  },
  {
    badge: "PETER'S WINTER DAY",
    burst: "PEACEFUL BREAK 🌲",
    text: "You wore the mask all semester and crushed it. This December, just be Peter Parker soaking in quiet winter mornings and holiday joy! ❄️❤️"
  },
  {
    badge: "HAPPY'S HOLIDAY CALL",
    burst: "HAPPY HOLIDAYS! 📱",
    text: "Happy Hogan's calling: 'Kid, congrats on wrapping the semester. Don't open a textbook till Jan 15 — Happy Holidays & Merry Christmas!' 📱🎅"
  },
  {
    badge: "HOLIDAY JACKPOT!",
    burst: "FACE IT, TIGER! 🎰",
    text: "Face it, Tiger… you just hit the Winter Break Jackpot! 🎰 Weeks of holiday warmth, New Year celebrations, and zero 8 AM classes! 🎄"
  },
  {
    badge: "STAN LEE'S WISH",
    burst: "EXCELSIOR! 🎆",
    text: "Excelsior, True Believer! Congrats on completing the sem — wishing you a Merry Christmas, Happy Holidays, and an epic New Year ahead! 💥🎄"
  },
  {
    badge: "YEAR-END PATROL",
    burst: "GOLDEN DECADE! 🌆",
    text: "Perched above the city watching the final sunsets of 2026 fade into a bright 2027. Something big is web-slinging in before next sem… 👀🌆"
  },
  {
    badge: "HARLEM SNOWFALL",
    burst: "MILES' CHRISTMAS! 🕷️",
    text: "Just like Miles swinging through snowy Harlem under Christmas lights: remember how far you've come this sem. Good luck for what comes next! ❄️✨"
  },
  {
    badge: "HOLIDAY SCROLL",
    burst: "MERRY MEMES! 📱",
    text: "Zero class alerts on your lockscreen and Aunt May just sent a Santa-Spidey meme. 📱☕ Cozy up and enjoy every minute of break!"
  },
  {
    badge: "SEMESTER HERO",
    burst: "CAREFUL, HE'S A HERO! 🚆",
    text: "You held this whole semester together with sheer grit and web-lines. 🚆🕸️ Now let the holidays carry you — Merry Christmas, champion! 🎄"
  },
  {
    badge: "HOLIDAY EDITION",
    burst: "EXTRA: BREAK TIME! 📰",
    text: "Daily Bugle Special: 'STUDENTS COMPLETE SEMESTER, VANISH INTO WINTER BREAK!' ☕ For once, even Jonah wishes you a Merry Christmas! 🎅"
  },
  {
    badge: "XMAS HAMMOCK",
    burst: "HIBERNATION MODE! 🕸️",
    text: "High-tensile holiday hammock strung between two cozy fire escapes! 😴🎄 Zero notifications, zero deadlines — pure Christmas nap physics."
  },
  {
    badge: "WINTER RESET",
    burst: "FRESH CURRENTS 🌊",
    text: "Washing off a semester's worth of exam fatigue! 🌲✨ Rest up over the holidays — our biggest Spider-Sense drop lands before Jan 15! 👀"
  },
  {
    badge: "HOLIDAY SNAPSHOT",
    burst: "35MM MEMORIES 📸",
    text: "No campus rush today — Peter's capturing winter sunsets and New Year memories on film! 📷❄️ Slow down and enjoy the break, hero."
  },
  {
    badge: "WINTER PEACE",
    burst: "ZERO STRESS! 🌸",
    text: "Your Spider-Sense scans the horizon: zero overdue assignments, zero alarms, 100% festive calm. Breathe in the holiday magic! ✨🎄"
  },
  {
    badge: "DECEMBRRR BREEZE",
    burst: "FREE AS WIND 🪁",
    text: "Like watching a lone kite glide in crisp December air — Peter knows the real holiday superpower is letting yourself rest guilt-free! 🪁❄️"
  },
  {
    badge: "CENTRAL PARK FROST",
    burst: "DEEP ROOTS 🌳",
    text: "Quiet winter shade overlooking the skyline as the year winds down. 🍃🏙️ Refill your energy bar for an unstoppable New Year!"
  },
  {
    badge: "TWO SPIDEYS, NEW YEAR",
    burst: "HAPPY NEW YEAR! 🌅",
    text: "Miles & Gwen watching the last sunset before the New Year: 'Same time next sem, stronger suit, bigger surprises.' 👀🌇 Stay tuned!"
  },
  {
    badge: "ROCKEFELLER SWING",
    burst: "NO WAY HOME XMAS! 🎄",
    text: "Swinging past the giant Rockefeller Christmas tree down Fifth Avenue in fresh snow! ❄️🎄 Wishing every hero a magical Christmas! 🕸️"
  },
  {
    badge: "NEON NEW YEAR",
    burst: "2027 UPGRADE! 🌃",
    text: "Glowing neon reflections lighting up the New Year sky! 🌌⚡ Rumor at Spider-HQ says a massive upgrade drops before next sem begins… 👀"
  },
  {
    badge: "TOP OF THE SEM",
    burst: "PROUD OF YOU! 👑",
    text: "Standing tall above the clouds as winter golden hour lights the city! 🌇✨ Congrats on finishing this semester — good luck for results & 2027!"
  },
  {
    badge: "SKYLINE SNOWGLOW",
    burst: "HOLIDAY VIEW! 🌆",
    text: "Stuck to the 80th floor watching December turn amber and silver. 🏙️🕸️ The best seat for New Year fireworks is always free for a Spider-Hero!"
  },
  {
    badge: "QUEENS WINTERS",
    burst: "HOME FOR HOLIDAYS 🕊️",
    text: "Weaving past snow-dusted cedar water towers while holiday bells chime across Queens. 🕊️🎄 Nothing beats being home for Christmas!"
  },
  {
    badge: "FIFTH AVE LIGHTS",
    burst: "HOLIDAY CAB! 🚖",
    text: "Cruising past sparkling Christmas window displays on Broadway with zero timetable to chase! 🚖🎄 Happy Holidays, friendly neighborhood hero!"
  },
  {
    badge: "FAR FROM CAMPUS",
    burst: "WINTER GETAWAY! 🛶",
    text: "Slingshotting far away from lecture halls this vacation! ❄️🍕 Wherever you travel for Christmas & New Year, carry Spider-Sense peace with you!"
  },
  {
    badge: "PERFECT BALANCE",
    burst: "WORK & HOLIDAYS 🎪",
    text: "Thanos wanted balance, Spider-Man knows real balance: grind hard all semester, then chill unconditionally all Christmas & New Year! 🎪🎄"
  },
  {
    badge: "GRATEFUL HERO",
    burst: "THANKFUL BREAK 🌾",
    text: "Semester battles won, friends made, lessons learned. Sitting peacefully on the porch wishing you warmth, joy, and a Merry Christmas! 🕊️🎄"
  },
  {
    badge: "WINTER DAYDREAM",
    burst: "HOLIDAY MAGIC 🍃",
    text: "Crisp winter skies and endless New Year dreams ahead! 🍃✨ Let your imagination fly before something huge arrives for next semester! 👀"
  },
  {
    badge: "NEW YEAR SUNBURST",
    burst: "SPOILER ALERT! ☀️",
    text: "Soaring into 2027 bright and fearless! ☀️🏙️ Big spoiler: Spider-Sense is cooking major new powers before Jan 15 — stay tuned, hero! 🕸️"
  },
  {
    badge: "WINTER CLOUDS",
    burst: "PEACEFUL NEW YEAR ☁️",
    text: "Bookbag tucked away till Jan 15, watching winter clouds drift into a brand new year. ☁️❄️ Good luck on everything ahead, hero!"
  },
  {
    badge: "THROUGH THE SMOKE",
    burst: "NEW YEAR RISING! 🔥",
    text: "The smoke clears on this semester and you're still standing! 🔥🕸️ Shake off the stress and swing boldly into Merry Christmas & 2027! 🎆"
  },
  {
    badge: "TINSEL REFLECTION",
    burst: "MERRY & BRIGHT! 🎄",
    text: "Lenses reflecting twinkling Christmas lights and New Year sparkles. 🎄✨ Wishing every Spider-Sense hero Happy Holidays & Merry Christmas! 🕷️"
  }
];

const HOLIDAY_SCENES = WEEKEND_SCENES.map((scene, i) => ({
  ...scene,
  ...HOLIDAY_SCENE_QUOTES[i % HOLIDAY_SCENE_QUOTES.length]
}));

function getCinemaScenes(now = new Date()) {
  return isVacationMode(now) ? HOLIDAY_SCENES : WEEKEND_SCENES;
}

/* ── TODAY TAB ── */
function renderTodayTab(todayR, nextUp) {
  const today = new Date();
  const dayName = DAY_NAMES[today.getDay()];

  if (!state.selectedSection) {
    return `
      <div class="panel panel-paper" style="padding:20px;text-align:center">
        <div class="action-burst small red" style="transform:rotate(-3deg)">HEY!</div>
        <div class="speech-bubble" style="margin:16px auto;max-width:260px">
          Select your section above, or load your timetable first!
        </div>
        <div class="mascot-zone sprite-wrap" style="height:220px"></div>
      </div>
    `;
  }

  if (isCinemaMode(today)) {
    const scenes = getCinemaScenes(today);
    if (weekendIndex === -1 || weekendIndex >= scenes.length) {
      weekendIndex = Math.floor(Math.random() * scenes.length);
    }
    const scene = scenes[weekendIndex];

    return `
      <div class="cinema-card" id="cinema-weekend-card" title="Tap anywhere to THWIP to next scene!">
        <div class="cinema-screen">
          ${scene.type === 'art' ? `
            <div class="living-art-layer">
              <img class="living-art-img" src="${scene.art}" style="object-position: ${scene.artPos || 'center center'};" alt="Spider-Man Living Art" />
              <canvas id="living-canvas" class="living-canvas"></canvas>
              <div class="sunbeam-glow"></div>
            </div>
          ` : `
            <video class="cinema-video-bg" src="${scene.video}" autoplay loop muted playsinline></video>
          `}
          <div class="cinema-overlay"></div>

          <div class="cinema-header">
            <div class="cinema-badge">${scene.badge}</div>
            <div class="cinema-scene-indicator">
              <span class="live-dot"></span> LIVE MOMENT
            </div>
          </div>
        </div>

        <div class="cinema-dialogue-stage">
          <div class="cinema-glass-bubble">
            <span class="cinema-title-tag">${scene.burst}</span>
            <p class="cinema-speech-text">${scene.text}</p>
          </div>
        </div>
      </div>
    `;
  }

  return `
    <!-- Clock + date panel -->
    <div class="panel" style="background:var(--ink);padding:12px;display:flex;align-items:center;justify-content:space-between">
      <div>
        <div class="font-bangers text-yellow" id="big-clock" style="font-size:2.6rem;letter-spacing:0.1em;line-height:1"></div>
        <div class="font-comic" style="color:var(--paper-dark);font-size:0.78rem;font-weight:700">
          ${dayName.toUpperCase()} · ${today.getDate()} ${MONTH_NAMES[today.getMonth()]} ${today.getFullYear()}
        </div>
      </div>
      <div style="width:90px;height:95px;flex-shrink:0">
        <div class="mascot-zone sprite-wrap" style="height:95px;width:90px"></div>
      </div>
    </div>

    <!-- Next Up hero panel (Full Comic Book Style) -->
    ${nextUp ? `
      <div class="panel" style="
        background: var(--red);
        border: 3.5px solid var(--ink);
        box-shadow: 5px 5px 0 var(--ink);
        padding: 12px 14px;
        position: relative;
        overflow: hidden;
      ">
        <div class="action-lines" style="opacity:0.25"></div>

        <!-- Top Caption Strip -->
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;position:relative;z-index:2;margin-bottom:6px;">
          <div class="caption-box" style="
            font-size:0.65rem;
            margin-bottom:0;
            padding:3px 8px;
            background:var(--yellow);
            border:2px solid var(--ink);
            box-shadow:2px 2px 0 var(--ink);
          ">
            NEXT MISSION ⚡
          </div>
        </div>

        <!-- Main Comic Layout -->
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;position:relative;z-index:2;">
          <!-- Left: Subject & Comic Badges -->
          <div style="flex:1;min-width:0;">
            <div class="font-bangers" style="
              font-size: 2.6rem;
              letter-spacing: 0.05em;
              line-height: 1;
              color: #ffffff;
              -webkit-text-stroke: 1.5px var(--ink);
              text-shadow: 3px 3px 0 var(--ink);
              word-break: break-word;
              overflow-wrap: anywhere;
            ">
              ${resolveSubject(nextUp)}
            </div>

            <!-- Comic Badges: Room & Mode -->
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:8px;">
              <span style="
                background: var(--white);
                color: var(--ink);
                font-family: 'Bangers', cursive;
                font-size: 0.82rem;
                letter-spacing: 0.05em;
                padding: 3px 8px;
                border: 2px solid var(--ink);
                box-shadow: 2px 2px 0 var(--ink);
                line-height: 1.1;
              ">
                📍 NB ${nextUp.room ? nextUp.room.replace(/^NB\s*/i, '') : 'TBA'}
              </span>
              <span style="
                background: ${nextUp.isLab ? 'var(--blue-mid)' : 'var(--white)'};
                color: ${nextUp.isLab ? '#fff' : 'var(--ink)'};
                font-family: 'Bangers', cursive;
                font-size: 0.82rem;
                letter-spacing: 0.05em;
                padding: 3px 8px;
                border: 2px solid var(--ink);
                box-shadow: 2px 2px 0 var(--ink);
                line-height: 1.1;
              ">
                ${nextUp.isLab ? '🧪 LAB MISSION' : '📚 THEORY CLASS'}
              </span>
            </div>
          </div>

          <!-- Right: Comic Slanted Time Stamp Box (White Paper Comic Style) -->
          <div style="
            background: var(--white);
            border: 3px solid var(--ink);
            box-shadow: 4px 4px 0 var(--ink);
            transform: rotate(3deg);
            padding: 6px 10px;
            text-align: center;
            flex-shrink: 0;
            min-width: 105px;
          ">
            <div style="
              font-family: 'Bangers', cursive;
              font-size: 0.72rem;
              color: var(--ink);
              letter-spacing: 0.08em;
              line-height: 1;
            ">
              ⏰ STARTS AT
            </div>
            
            <div class="font-bangers" style="
              font-size: 1.45rem;
              color: var(--red);
              -webkit-text-stroke: 0.5px var(--ink);
              text-shadow: 1px 1px 0 var(--ink);
              letter-spacing: 0.04em;
              line-height: 1.05;
              margin: 2px 0;
            ">
              ${nextUp.timeLabel}
            </div>

            <div style="
              background: var(--ink);
              color: var(--yellow);
              font-family: 'Bangers', cursive;
              font-size: 0.72rem;
              letter-spacing: 0.05em;
              padding: 2px 6px;
              border-radius: 2px;
              line-height: 1.1;
              margin-top: 3px;
              white-space: nowrap;
            ">
              ⚡ ALERT ${formatReminderTime(nextUp)}
            </div>
          </div>
        </div>
      </div>
    ` : `
      <div class="panel panel-paper" style="padding:12px;text-align:center">
        <div class="caption-box" style="font-size:0.65rem;margin-bottom:6px">STATUS</div>
        <div class="action-burst small" style="color:var(--blue)">ALL CLEAR!</div>
        <div class="font-comic" style="font-size:0.82rem;margin-top:4px;color:var(--ink-mid)">
          No more classes today, hero! ✅
        </div>
      </div>
    `}

    <!-- Today's missions list -->
    <div style="background:var(--paper);border:var(--border);padding:0">
      <div style="background:var(--ink);padding:8px 12px;border-bottom:3px solid var(--ink);">
        <span class="font-bangers text-yellow" style="letter-spacing:0.1em;font-size:1rem">
          📋 ${dayName.toUpperCase()}'S MISSIONS (${todayR.length})
        </span>
      </div>
      <div class="stagger" style="padding:6px;display:flex;flex-direction:column;gap:6px;">
        ${todayR.length === 0
          ? `<div style="padding:16px;text-align:center;color:var(--ink-mid)" class="font-comic">No classes scheduled today!</div>`
          : todayR.map((r, i) => renderReminderCard(r, r === nextUp)).join('')
        }
      </div>
    </div>
  `;
}

function renderReminderCard(r, isNext) {
  const done    = isPast(r);
  const ongoing = !done && isOngoing(r);
  // Compute progress through the 55-min slot (0–100)
  const progressPct = ongoing ? (() => {
    const now = new Date();
    const elapsed = (now.getHours() * 60 + now.getMinutes()) - (r.hour * 60 + r.minute);
    return Math.min(100, Math.max(0, Math.round((elapsed / 55) * 100)));
  })() : 0;

  const displayText = resolveDisplayText(r);
  return `
    <div class="reminder-panel ${isNext ? 'next-up' : ''} ${done ? 'done' : ''} ${ongoing ? 'ongoing' : ''}" data-time="${r.timeLabel}"
         style="${ongoing ? 'border-color:var(--blue);border-width:3px;background:#F0F8FF;' : ''}">
      ${ongoing ? `
        <div style="position:absolute;bottom:0;left:0;height:3px;width:${progressPct}%;background:var(--blue);transition:width 1s linear;z-index:3;border-radius:0 2px 2px 0"></div>
      ` : ''}
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
        <div style="flex:1;min-width:0;">
          <!-- Subject badge: short label for quick scan -->
          <div class="subject-tag" style="word-break:break-word;overflow-wrap:anywhere;white-space:normal;">
            ${r.isLab ? '🧪 ' : '📚 '}${resolveSubject(r)}
          </div>
          <!-- Full cell text: shows all concurrent classes across '/' separators -->
          <div class="font-comic" style="
            font-size:0.78rem;
            line-height:1.45;
            color:var(--ink-mid);
            margin-top:4px;
            word-break:break-word;
            overflow-wrap:anywhere;
            white-space:normal;
            border-left:3px solid var(--red);
            padding-left:6px;
          ">${displayText}</div>
        </div>
        <div style="text-align:center;min-width:68px;flex-shrink:0;">
          ${isNext ? `
            <div class="next-badge" style="
              background: var(--red);
              color: #fff;
              font-family: 'Bangers', cursive;
              font-size: 0.8rem;
              letter-spacing: 0.08em;
              padding: 2px 8px;
              border: 2px solid var(--ink);
              box-shadow: 2px 2px 0 var(--ink);
              display: inline-block;
              margin-top: 14px;
            ">
              NEXT
            </div>
          ` : ''}
          ${ongoing ? `
            <div style="
              font-family: 'Bangers', cursive;
              font-size: 0.84rem;
              letter-spacing: 0.06em;
              color: #FFE600;
              -webkit-text-stroke: 1.2px var(--ink);
              text-shadow: 2px 2px 0 var(--blue), 3.5px 3.5px 0 var(--ink);
              transform: rotate(-7deg);
              display: inline-block;
              margin-top: 16px;
              line-height: 1.08;
              animation: burst-pulse 1.4s ease-in-out infinite;
            ">
              MISSION<br>ONGOING<br><span style="font-size:1rem;">⚡</span>
            </div>
          ` : ''}
          ${done ? `
            <div style="
              font-family: 'Bangers', cursive;
              font-size: 0.84rem;
              letter-spacing: 0.06em;
              color: #FFE600;
              -webkit-text-stroke: 1.2px var(--ink);
              text-shadow: 2px 2px 0 var(--red), 3.5px 3.5px 0 var(--ink);
              transform: rotate(-7deg);
              display: inline-block;
              margin-top: 16px;
              line-height: 1.08;
            ">
              MISSION<br>COMPLETE!<br><span style="font-size:0.95rem;">✅</span>
            </div>
          ` : ''}
        </div>
      </div>
    </div>
  `;
}



/* ── WEEK TAB ── */
function renderWeekTab() {
  if (!state.selectedSection) {
    return `<div class="panel panel-paper" style="padding:20px;text-align:center">
      <div class="font-comic">Select a section first!</div>
    </div>`;
  }

  const weekR = filterSubjects(getWeekReminders(state.timetable, state.selectedSection));
  const byDay = {};
  for (let d = 1; d <= 5; d++) byDay[d] = weekR.filter(r => r.day === d);

  return `
    <div style="display:flex;flex-direction:column;gap:var(--panel-gap)">
      ${[1,2,3,4,5].map(day => `
        <div class="panel panel-paper" style="overflow:hidden">
          <div style="background:${day % 2 === 0 ? 'var(--blue)' : 'var(--red)'};padding:6px 12px;border-bottom:3px solid var(--ink);">
            <span class="font-bangers text-white" style="letter-spacing:0.1em">${DAY_NAMES[day].toUpperCase()} · ${byDay[day].length} classes</span>
          </div>
          ${byDay[day].length === 0
            ? `<div style="padding:10px 12px;color:var(--ink-mid)" class="font-comic font-size:0.82rem">Free day!</div>`
            : `<div style="padding:6px;display:flex;flex-direction:column;gap:4px">
                ${byDay[day].map(r => `
                  <div style="display:flex;align-items:flex-start;gap:8px;padding:6px 8px;border:2px solid var(--ink);background:var(--white)">
                    <div class="font-bangers" style="font-size:0.75rem;color:var(--red);min-width:52px;flex-shrink:0;padding-top:2px">${r.timeLabel}</div>
                    <div style="flex:1;min-width:0;">
                      <div class="font-bangers" style="font-size:1rem">${r.isLab ? '🧪 ' : ''}${resolveSubject(r)}</div>
                      <!-- Full cell text with word-wrap so multi-class strings don't overflow -->
                      <div class="font-comic" style="
                        font-size:0.72rem;
                        color:var(--ink-mid);
                        margin-top:2px;
                        word-break:break-word;
                        overflow-wrap:anywhere;
                        white-space:normal;
                        line-height:1.4;
                      ">${resolveDisplayText(r)}</div>
                    </div>
                  </div>
                `).join('')}
              </div>`
          }
        </div>
      `).join('')}
    </div>
  `;
}

/* ── LIVE NOTIFICATION STATUS BADGE ── */
async function mountNotifStatusCard(mount) {
  if (!mount) return;

  const permission  = 'Notification' in window ? Notification.permission : 'denied';
  const storedToken = localStorage.getItem('fcm_token');
  const hasSection  = !!state.selectedSection;

  // Determine status
  const vacationOn = isVacationMode();
  let dot, label, sub, showBtn, isBlocked;
  if (permission === 'granted' && storedToken && vacationOn) {
    dot       = '🌴';
    label     = 'PUSH ALERTS: VACATION PAUSE';
    sub       = 'Winter break mode active through 15 Jan 2027 — class & assignment reminders are paused and will auto-resume when college reopens! 🕸️';
    showBtn   = false;
    isBlocked = false;
  } else if (permission === 'granted' && storedToken) {
    dot       = '🟢';
    label     = 'PUSH ALERTS: ACTIVE & LINKED';
    sub       = '10 min reminders armed before every class. You\'re locked in, hero! 🕷️';
    showBtn   = false;
    isBlocked = false;
  } else if (permission === 'denied') {
    dot       = '🔴';
    label     = 'PUSH ALERTS: BLOCKED';
    sub       = 'Notifications are blocked in your browser. Open Site Settings → Allow, then reload.';
    showBtn   = true;
    isBlocked = true;
  } else if (permission === 'granted' && !storedToken) {
    dot       = '🔴';
    label     = 'PUSH ALERTS: NOT LINKED';
    sub       = 'Permission granted but token lost. Tap below to re-link in one shot.';
    showBtn   = true;
    isBlocked = false;
  } else {
    dot       = '🟡';
    label     = 'PUSH ALERTS: NOT ACTIVATED';
    sub       = 'Activate to get class reminders 10 min before each session.';
    showBtn   = true;
    isBlocked = false;
  }

  mount.innerHTML = `
    <div class="panel panel-paper" style="padding:16px;position:relative;overflow:hidden">
      <div class="action-lines-dark action-lines" style="opacity:0.05;position:absolute;inset:0"></div>

      <div class="caption-box" style="font-size:0.65rem;margin-bottom:12px;background:var(--blue);color:#fff">
        NOTIFICATION ALERTS 🔔
      </div>

      <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;position:relative;z-index:2;">
        <span style="font-size:1.5rem;line-height:1;flex-shrink:0;">${dot}</span>
        <span class="font-bangers" style="font-size:1.15rem;letter-spacing:0.04em;color:var(--ink);line-height:1.2;">${label}</span>
      </div>

      <div class="font-comic" style="font-size:0.8rem;font-weight:700;color:var(--ink-mid);line-height:1.5;margin-bottom:${showBtn ? '14px' : '8px'};position:relative;z-index:2;">
        ${sub}
      </div>

      ${!showBtn ? `
        <div class="caption-box" style="font-size:0.65rem;background:var(--yellow);color:var(--ink);border-color:var(--ink);display:inline-flex;align-items:center;gap:5px;position:relative;z-index:2;">
          ${vacationOn ? '⏸ Paused for' : '✓ Armed for'}: <strong>${state.selectedSection || 'Not set'}</strong>
        </div>
      ` : `
        <button id="notif-reactivate-btn" class="btn-comic ${isBlocked ? '' : 'red'} w-full"
                style="font-size:0.88rem;padding:10px 14px;position:relative;z-index:2;">
          ${isBlocked ? '⚙️ HOW TO FIX IN SETTINGS' : '🔔 ACTIVATE NOTIFICATIONS'}
        </button>
      `}
    </div>
  `;

  const btn = mount.querySelector('#notif-reactivate-btn');
  if (!btn) return;

  btn.addEventListener('click', async () => {
    if (isBlocked) {
      renderToast(
        'Enable in Browser Settings ⚙️',
        'Tap the 🔒 lock icon in your address bar → Site Settings → Notifications → Allow.',
        '🔔', 8000
      );
      return;
    }

    if (!hasSection || !state.timetable?.length) {
      renderToast('Upload Timetable First 📂', 'Load your timetable before activating reminders.', '⚠️', 4000);
      return;
    }

    btn.disabled = true;
    btn.textContent = '⏳ ACTIVATING…';

    try {
      const token = await requestFCMToken();
      if (!token) {
        renderToast('Activation Failed ❌', 'Could not get notification token. Try again.', '❌', 4000);
        btn.disabled = false;
        btn.textContent = '🔔 ACTIVATE NOW';
        return;
      }

      localStorage.setItem('fcm_token', token);
      const name = localStorage.getItem('user_name') || '';
      await saveTimetableToFirestore(token, state.selectedSection, state.timetable, state.chosenSubjects, name);

      renderToast('THWIP! Notifications Armed 🟢', '10-min class reminders are now active!', '🔔', 4000);
      mountNotifStatusCard(mount);
    } catch (err) {
      console.error('[THWIP] Re-activate error:', err);
      renderToast('Error', err.message || 'Something went wrong.', '❌', 4000);
      btn.disabled = false;
      btn.textContent = '🔔 ACTIVATE NOW';
    }
  });
}

/* ── SETTINGS & TIMETABLE MANAGER TAB ── */
function renderSettingsTab() {
  const muted          = isNavSoundMuted();
  const communityNotif = isCommunityNotifsEnabled();
  return `
    <div style="display:flex;flex-direction:column;gap:12px">
      <!-- 1. Hero Profile & Sign-In Card -->
      <div id="auth-card-mount" style="display:flex;flex-direction:column;gap:10px;"></div>

      <!-- 2. Live Notification Status Badge -->
      <div id="notif-status-mount"></div>

      <!-- 3. Sound Settings Card -->
      <div class="panel panel-paper" style="padding:14px 16px;position:relative;overflow:hidden">
        <div class="action-lines-dark action-lines" style="opacity:0.05;position:absolute;inset:0"></div>
        <div class="caption-box" style="font-size:0.65rem;margin-bottom:12px;background:var(--blue);color:#fff">
          SOUND SETTINGS 🔊
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;position:relative;z-index:2;">
          <div>
            <div class="font-bangers" style="font-size:1rem;letter-spacing:0.04em;color:var(--ink);">NAV SOUNDS</div>
            <div class="font-comic" style="font-size:0.78rem;color:var(--ink-mid);font-weight:700;line-height:1.4;margin-top:2px;">
              ${muted ? '🔇 Tap the switch to unmute navigation click sounds.' : '🔊 Tab-switching click sounds are on.'}
            </div>
          </div>
          <label id="nav-sound-toggle-wrap" style="position:relative;display:inline-block;width:46px;height:26px;flex-shrink:0;cursor:pointer;">
            <input type="checkbox" id="nav-sound-toggle" ${muted ? '' : 'checked'}
                   style="opacity:0;width:0;height:0;position:absolute;">
            <span style="
              position:absolute;inset:0;
              background:${muted ? '#ccc' : 'var(--red)'};
              border:2px solid var(--ink);
              border-radius:13px;
              transition:background 0.2s;
            ">
              <span style="
                position:absolute;
                left:${muted ? '2px' : '22px'};
                top:2px;
                width:18px;height:18px;
                background:#fff;
                border:2px solid var(--ink);
                border-radius:50%;
                transition:left 0.2s;
              "></span>
            </span>
          </label>
        </div>
      </div>

      <!-- 4. Community Notifications Card -->
      <div class="panel panel-paper" style="padding:14px 16px;position:relative;overflow:hidden">
        <div class="action-lines-dark action-lines" style="opacity:0.05;position:absolute;inset:0"></div>
        <div class="caption-box" style="font-size:0.65rem;margin-bottom:12px;background:var(--blue);color:#fff">
          COMMUNITY NOTIFICATIONS 🔔
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;position:relative;z-index:2;">
          <div>
            <div class="font-bangers" style="font-size:1rem;letter-spacing:0.04em;color:var(--ink);">WEB POSTS</div>
            <div class="font-comic" style="font-size:0.78rem;color:var(--ink-mid);font-weight:700;line-height:1.4;margin-top:2px;">
              ${communityNotif
                ? '🔔 Get notified when heroes post in the Spider-Web.'
                : '🔕 Community post alerts are muted for this device.'}
            </div>
          </div>
          <label id="community-notif-toggle-wrap" style="position:relative;display:inline-block;width:46px;height:26px;flex-shrink:0;cursor:pointer;">
            <input type="checkbox" id="community-notif-toggle" ${communityNotif ? 'checked' : ''}
                   style="opacity:0;width:0;height:0;position:absolute;">
            <span style="
              position:absolute;inset:0;
              background:${communityNotif ? 'var(--red)' : '#ccc'};
              border:2px solid var(--ink);
              border-radius:13px;
              transition:background 0.2s;
            ">
              <span style="
                position:absolute;
                left:${communityNotif ? '22px' : '2px'};
                top:2px;
                width:18px;height:18px;
                background:#fff;
                border:2px solid var(--ink);
                border-radius:50%;
                transition:left 0.2s;
              "></span>
            </span>
          </label>
        </div>
      </div>

      <!-- 5. Tab Guide Tour Card -->
      <div class="panel panel-paper" style="padding:14px 16px;position:relative;overflow:hidden">
        <div class="action-lines-dark action-lines" style="opacity:0.05;position:absolute;inset:0"></div>
        <div class="caption-box" style="font-size:0.65rem;margin-bottom:12px;background:var(--red);color:#fff">
          TAB GUIDE TOUR 🗺️
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;position:relative;z-index:2;">
          <div>
            <div class="font-bangers" style="font-size:1rem;letter-spacing:0.04em;color:var(--ink);">FEATURE TOUR</div>
            <div class="font-comic" style="font-size:0.78rem;color:var(--ink-mid);font-weight:700;line-height:1.4;margin-top:2px;">
              Replay the 1-time briefing toasts explaining what each tab does.
            </div>
          </div>
          <button id="btn-replay-tab-tour" class="btn-comic blue" style="font-size:0.75rem;padding:8px 12px;white-space:nowrap;cursor:pointer;flex-shrink:0;">
            REPLAY TOUR
          </button>
        </div>
      </div>

      <!-- 6. Timetable Manager & Upload Card -->
      <div class="panel panel-paper" style="padding:16px;position:relative;overflow:hidden">
        <div class="action-lines-dark action-lines" style="opacity:0.05;position:absolute;inset:0"></div>
        <div class="caption-box" style="font-size:0.65rem;margin-bottom:12px;background:var(--blue);color:#fff">
          TIMETABLE MANAGER 📂
        </div>

        <!-- Mascot + speech bubble -->
        <div style="display:flex;align-items:flex-end;gap:12px;margin-bottom:16px;position:relative;z-index:5">
          <div class="mascot-zone sprite-wrap" data-sprite="upside_down" data-anim="animate-float" style="height:110px;width:95px;flex-shrink:0"></div>
          <div class="speech-bubble" style="font-size:0.82rem;margin-bottom:14px">
            Need to update or re-upload your schedule? Drop the <strong>timetable .xlsx</strong> below!
          </div>
        </div>

        <!-- Upload zone -->
        <div class="upload-zone" id="upload-zone">
          <input type="file" id="xlsx-file-input" accept=".xlsx,.xls" aria-label="Upload timetable XLSX file">
          <div style="font-size:2.3rem;margin-bottom:6px">📂</div>
          <div class="font-bangers" style="font-size:1.15rem;letter-spacing:0.05em">DROP NEW .XLSX HERE</div>
          <div class="font-comic" style="font-size:0.78rem;color:var(--ink-mid);margin-top:4px">
            or tap to browse · Supports .xlsx / .xls
          </div>
        </div>

        <!-- Parse status -->
        <div id="parse-status" class="mt-3"></div>

        <!-- Section select after parse -->
        <div id="post-parse" class="hidden mt-3">
          <div class="font-bangers" style="font-size:1rem;margin-bottom:6px">CHOOSE YOUR SECTION:</div>
          <select class="select-comic" id="post-parse-section">
            <option value="">-- SELECT YOUR SECTION --</option>
          </select>
          <button class="btn-comic red w-full mt-3" id="btn-load-section">LOAD MY TIMETABLE! →</button>
        </div>
      </div>

      <!-- 5. Quick Tip -->
      <div class="panel panel-paper" style="padding:12px">
        <div class="caption-box" style="font-size:0.65rem;margin-bottom:8px">QUICK TIP</div>
        <div class="font-comic" style="font-size:0.8rem;line-height:1.5">
          📲 Get your timetable <strong>.xlsx</strong> file from your college WhatsApp group or Gmail, then drop it above!
        </div>
      </div>

      <!-- 6. Hero Hotline -->
      ${renderHeroHotline()}
    </div>
  `;
}

/* ── Nav ── */
function renderNav() {
  const items = [
    { id: 'today',     icon: '⚡', label: 'TODAY'    },
    { id: 'week',      icon: '📅', label: 'WEEK'     },
    { id: 'vault',     icon: '📚', label: 'VAULT'    },
    { id: 'community', icon: '🕸️', label: 'WEB'      },
    { id: 'tasks',     icon: '📋', label: 'TASKS'    },
  ];
  return `
    <div class="comic-nav-wrap">
      <div class="comic-nav">
        <!-- Dynamic Organic Spiderweb & Crawling Spiders Canvas -->
        <canvas id="comic-nav-canvas" class="comic-nav-canvas"></canvas>

        <!-- Suit Web Mesh Texture Overlay -->
        <div class="comic-nav-mesh"></div>

        <!-- Left Corner Web SVG -->
        <svg class="comic-nav-web-left" viewBox="0 0 40 40" fill="none" stroke="rgba(255,255,255,0.7)" stroke-width="1.4">
          <path d="M0,0 L40,0 M0,0 L32,24 M0,0 L18,36 M0,0 L0,40" />
          <path d="M10,0 Q8,10 0,10" />
          <path d="M20,0 Q16,20 0,20" />
          <path d="M30,0 Q24,30 0,30" />
        </svg>

        <!-- Right Corner Web SVG -->
        <svg class="comic-nav-web-right" viewBox="0 0 40 40" fill="none" stroke="rgba(255,255,255,0.7)" stroke-width="1.4">
          <path d="M0,0 L40,0 M0,0 L32,24 M0,0 L18,36 M0,0 L0,40" />
          <path d="M10,0 Q8,10 0,10" />
          <path d="M20,0 Q16,20 0,20" />
          <path d="M30,0 Q24,30 0,30" />
        </svg>

        ${items.map(i => `
          <div class="comic-nav-item ${state.activeTab === i.id ? 'active' : ''}" data-nav="${i.id}">
            <span class="nav-icon">${i.icon}</span>
            <span class="nav-label">${i.label}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

/* ── Dynamic Spiderweb & Crawling Spiders Engine ── */
let navAnimId = null;
let navSpiders = null;
let navShootingStrands = [];
let navSilkParticles = [];
let navWebVibration = 0;
let navTime = 0;
let navResizeHandler = null;

function triggerNavShoot(startX, startY, targetX, targetY) {
  navWebVibration = 1.0;
  navShootingStrands.push({
    x1: startX, y1: startY,
    x2: targetX, y2: targetY,
    age: 0,
    maxAge: 30
  });
  for (let i = 0; i < 10; i++) {
    const angle = Math.atan2(targetY - startY, targetX - startX) + (Math.random() - 0.5) * 1.5;
    const speed = Math.random() * 5 + 2;
    navSilkParticles.push({
      x: targetX, y: targetY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      alpha: 1.0,
      size: Math.random() * 2 + 1
    });
  }
  if (navSpiders && navSpiders.hanger) {
    navSpiders.hanger.currentLen = 5;
    navSpiders.hanger.targetLen = 16 + Math.random() * 4;
  }
  if (navSpiders && navSpiders.c1) {
    navSpiders.c1.speed = 1.1;
  }
}

function initNavSpiderWeb() {
  if (navAnimId) {
    cancelAnimationFrame(navAnimId);
    navAnimId = null;
  }

  const canvas = dashContainer ? dashContainer.querySelector('#comic-nav-canvas') : null;
  const navBar = dashContainer ? dashContainer.querySelector('.comic-nav') : null;
  if (!canvas || !navBar) return;

  const ctx = canvas.getContext('2d');
  let width = 0, height = 0;

  function resize() {
    const rect = navBar.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    if (width === 0 || height === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (navSpiders && navSpiders.hanger) {
      navSpiders.hanger.x = width - 14;
    }
    if (navSpiders && navSpiders.c1 && navSpiders.c1.targetX > width - 30) {
      navSpiders.c1.targetX = width - 35;
    }
  }

  if (navResizeHandler) {
    window.removeEventListener('resize', navResizeHandler);
  }
  navResizeHandler = resize;
  window.addEventListener('resize', navResizeHandler, { passive: true });

  if (!navSpiders) {
    navSpiders = {
      c1: { x: 40, y: 5, targetX: 360, speed: 0.5, size: 5.2, legPhase: 0, facingAngle: 0 },
      c2: { x: 10, y: 22, targetX: 14, targetY: 26, speed: 0.25, size: 4.4, legPhase: 1.5, facingAngle: Math.PI / 4 },
      hanger: { x: 395, anchorY: -2, currentLen: 10, targetLen: 18, swingAngle: 0, size: 5.2 }
    };
  }

  resize();

  function drawSpider(cx, cy, size, angle, legCycle, hasThread, threadY) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    if (hasThread) {
      ctx.save();
      ctx.rotate(-angle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, threadY - cy);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.restore();
    }

    const legConfigs = [
      { angle: -0.85, reach: size * 2.3, bend: 0.7 },
      { angle: -0.35, reach: size * 2.0, bend: 0.5 },
      { angle: 0.35,  reach: size * 2.0, bend: -0.5 },
      { angle: 0.85,  reach: size * 2.4, bend: -0.7 }
    ];

    for (let side = -1; side <= 1; side += 2) {
      legConfigs.forEach((leg, idx) => {
        const phaseOffset = idx * 0.85 + (side === 1 ? Math.PI : 0);
        const legWiggle = Math.sin(legCycle + phaseOffset) * (size * 0.3);
        const baseAngle = leg.angle + (legWiggle / size) * 0.22;
        const rootX = side * (size * 0.35);
        const rootY = (idx - 1.5) * (size * 0.3);

        const kneeX = rootX + side * Math.cos(baseAngle) * (leg.reach * 0.55);
        const kneeY = rootY + Math.sin(baseAngle) * (leg.reach * 0.55) - (size * 0.3);
        const tipX = rootX + side * Math.cos(baseAngle) * leg.reach + side * (leg.bend * size * 0.35);
        const tipY = rootY + Math.sin(baseAngle) * leg.reach + (size * 0.3) + legWiggle;

        ctx.strokeStyle = '#05070d';
        ctx.lineWidth = size * 0.26;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(rootX, rootY);
        ctx.lineTo(kneeX, kneeY);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = size * 0.15;
        ctx.stroke();

        ctx.fillStyle = '#E8392A';
        ctx.beginPath();
        ctx.arc(kneeX, kneeY, size * 0.16, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    ctx.fillStyle = '#0f131d';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.ellipse(0, -size * 0.2, size * 0.42, size * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-size * 0.16, -size * 0.32, size * 0.09, 0, Math.PI * 2);
    ctx.arc(size * 0.16, -size * 0.32, size * 0.09, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f131d';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.ellipse(0, size * 0.52, size * 0.55, size * 0.82, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#E8392A';
    ctx.beginPath();
    ctx.moveTo(0, size * 0.3);
    ctx.lineTo(size * 0.25, size * 0.52);
    ctx.lineTo(0, size * 0.75);
    ctx.lineTo(-size * 0.25, size * 0.52);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawCornerWeb(cx, cy, radius, spokes, rings, startAngle, vib) {
    const angleSpread = Math.PI / 2;
    const angles = [];
    for (let i = 0; i <= spokes; i++) {
      const a = startAngle + (angleSpread / spokes) * i;
      angles.push(a);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
      ctx.stroke();
    }
    for (let r = 1; r <= rings; r++) {
      const dist = (radius / rings) * r;
      const alpha = 0.38 * (1 - r / (rings + 2));
      for (let i = 0; i < angles.length - 1; i++) {
        const a1 = angles[i], a2 = angles[i + 1];
        const p1x = cx + Math.cos(a1) * dist, p1y = cy + Math.sin(a1) * dist;
        const p2x = cx + Math.cos(a2) * dist, p2y = cy + Math.sin(a2) * dist;
        const midX = (p1x + p2x) / 2, midY = (p1y + p2y) / 2;
        const sag = dist * 0.11 + vib * 0.4;
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(p1x, p1y);
        ctx.quadraticCurveTo(midX - Math.sin((a1 + a2) / 2) * sag, midY + Math.cos((a1 + a2) / 2) * sag, p2x, p2y);
        ctx.stroke();
      }
    }
  }

  function drawWebs(t) {
    const vib = Math.sin(t * 18) * (navWebVibration * 2.5);
    const segs = 18;
    const step = width / segs;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < segs; i++) {
      const x1 = i * step, x2 = (i + 1) * step;
      const sag = (i % 2 === 0 ? 9 : 14) + Math.sin(i * 1.6) * 3 + vib;
      ctx.moveTo(x1, 0);
      ctx.quadraticCurveTo((x1 + x2) / 2, sag, x2, 0);
      ctx.moveTo((x1 + x2) / 2, sag);
      ctx.lineTo((x1 + x2) / 2 + 5, 0);
    }
    ctx.stroke();

    drawCornerWeb(0, 0, 110, 7, 5, 0, vib);
    drawCornerWeb(width, 0, 110, 7, 5, Math.PI / 2, vib);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(15, 14);
    ctx.quadraticCurveTo(width / 2, 26 + vib, width - 15, 14);
    ctx.moveTo(35, 36);
    ctx.quadraticCurveTo(width / 2, 44 - vib, width - 35, 36);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    for (let k = 1; k <= 5; k++) {
      const kx = (width / 6) * k;
      const ky = 14 + Math.sin(k * 2) * 6;
      ctx.beginPath();
      ctx.arc(kx, ky, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function loop() {
    if (!canvas.isConnected) {
      if (navAnimId) {
        cancelAnimationFrame(navAnimId);
        navAnimId = null;
      }
      return;
    }
    navAnimId = requestAnimationFrame(loop);
    if (width === 0 || height === 0) {
      resize();
      if (width === 0 || height === 0) return;
    }
    ctx.clearRect(0, 0, width, height);
    navTime += 0.03;
    navWebVibration *= 0.94;

    drawWebs(navTime);

    // Shooting Strands
    for (let i = navShootingStrands.length - 1; i >= 0; i--) {
      const s = navShootingStrands[i];
      s.age++;
      const prog = Math.min(1, s.age / 7);
      const curX = s.x1 + (s.x2 - s.x1) * prog;
      const curY = s.y1 + (s.y2 - s.y1) * prog;
      const wobble = Math.sin(s.age * 0.9) * 10 * (1 - s.age / s.maxAge);
      ctx.strokeStyle = '#ffffff';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 5;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.quadraticCurveTo((s.x1 + curX) / 2, (s.y1 + curY) / 2 + wobble, curX, curY);
      ctx.stroke();
      ctx.shadowBlur = 0;
      if (s.age >= s.maxAge) navShootingStrands.splice(i, 1);
    }

    // Silk Particles
    for (let j = navSilkParticles.length - 1; j >= 0; j--) {
      const p = navSilkParticles[j];
      p.x += p.vx; p.y += p.vy;
      p.alpha -= 0.04;
      p.vx *= 0.93; p.vy *= 0.93;
      if (p.alpha <= 0) { navSilkParticles.splice(j, 1); continue; }
      ctx.fillStyle = '#ffffff';
      ctx.globalAlpha = p.alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Crawler 1: top canopy rail (y = 5)
    const dx1 = navSpiders.c1.targetX - navSpiders.c1.x;
    if (Math.abs(dx1) > 2) {
      navSpiders.c1.x += Math.sign(dx1) * navSpiders.c1.speed;
      navSpiders.c1.facingAngle = dx1 > 0 ? Math.PI / 2 : -Math.PI / 2;
      navSpiders.c1.legPhase += navSpiders.c1.speed * 0.45;
    } else {
      navSpiders.c1.targetX = navSpiders.c1.x < 100 ? width - 40 : 35;
      navSpiders.c1.y = 5;
    }
    drawSpider(navSpiders.c1.x, navSpiders.c1.y, navSpiders.c1.size, navSpiders.c1.facingAngle, navSpiders.c1.legPhase, false);

    // Crawler 2: left corner web hub
    const dx2 = navSpiders.c2.targetX - navSpiders.c2.x;
    const dy2 = navSpiders.c2.targetY - navSpiders.c2.y;
    const d2 = Math.hypot(dx2, dy2);
    if (d2 > 2) {
      navSpiders.c2.facingAngle = Math.atan2(dy2, dx2) + Math.PI / 2;
      navSpiders.c2.x += Math.cos(Math.atan2(dy2, dx2)) * navSpiders.c2.speed;
      navSpiders.c2.y += Math.sin(Math.atan2(dy2, dx2)) * navSpiders.c2.speed;
      navSpiders.c2.legPhase += navSpiders.c2.speed * 0.45;
    } else {
      navSpiders.c2.targetX = 8 + Math.random() * 8;
      navSpiders.c2.targetY = 14 + Math.random() * 16;
    }
    drawSpider(navSpiders.c2.x, navSpiders.c2.y, navSpiders.c2.size, navSpiders.c2.facingAngle, navSpiders.c2.legPhase, false);

    // Hanging Spider: right corner web hub
    if (navSpiders.hanger) {
      const diff = navSpiders.hanger.targetLen - navSpiders.hanger.currentLen;
      navSpiders.hanger.currentLen += diff * 0.09;
      navSpiders.hanger.swingAngle = Math.sin(navTime * 2.2) * 0.16;
      const hX = navSpiders.hanger.x + Math.sin(navSpiders.hanger.swingAngle) * 7;
      const hY = navSpiders.hanger.anchorY + navSpiders.hanger.currentLen;
      drawSpider(hX, hY, navSpiders.hanger.size, Math.PI + navSpiders.hanger.swingAngle, Math.sin(navTime * 3) * 0.5, true, navSpiders.hanger.anchorY);
    }
  }

  loop();
}

/* ── Helpers ── */
function formatReminderTime(r) {
  const h = r.hour;
  const m = r.minute - 10;
  const actualH = m < 0 ? h - 1 : h;
  const actualM = m < 0 ? 60 + m : m;
  const ampm = actualH >= 12 ? 'PM' : 'AM';
  const displayH = actualH >= 12 ? (actualH === 12 ? 12 : actualH - 12) : (actualH || 12);
  return `${displayH}:${String(actualM).padStart(2, '0')} ${ampm}`;
}

function updateClock() {
  const now = new Date();
  const h = now.getHours(), m = now.getMinutes();
  const ampm = h >= 12 ? 'PM' : 'AM';
  const dh = h > 12 ? h - 12 : h || 12;
  const timeStr = `${dh}:${String(m).padStart(2, '0')} ${ampm}`;

  const bigClock = document.getElementById('big-clock');
  if (bigClock) bigClock.textContent = timeStr;
}

function updateNextUp() {
  // Re-render today tab if active (skip in cinema mode)
  if (state.activeTab === 'today' && dashContainer) {
    if (isCinemaMode()) return;

    const todayR = getTodayReminders(state.timetable, state.selectedSection);
    const nextUp = getNextReminder(todayR);
    const tabContent = dashContainer.querySelector('#tab-content');
    if (tabContent) {
      tabContent.innerHTML = renderTodayTab(todayR, nextUp);
      dashContainer.querySelectorAll('.mascot-zone').forEach(mascotZone => {
        renderSprite(mascotZone, ALL_SPRITES, { anim: nextUp ? 'animate-swing' : 'animate-float' });
      });
      updateClock();
    }
  }
}

/* ── Wire Events ── */
function wireEvents() {
  // Tab switcher (top)
  dashContainer.querySelectorAll('.btn-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      playNavigationSound();
      stopLivingAtmosphere();
      stopWeekendAutoRotate();
      if (btn.dataset.tab === 'today' && state.activeTab !== 'today') {
        // Returned to cinema screen: automatically advance to fresh scene
        weekendIndex = (weekendIndex + 1) % getCinemaScenes().length;
      }
      if (state.activeTab === 'vault' && btn.dataset.tab !== 'vault') {
        resetVaultState();
      }
      state.activeTab = btn.dataset.tab;
      render();
    });
  });

  // Bottom nav
  dashContainer.querySelectorAll('.comic-nav-item').forEach(item => {
    item.addEventListener('click', () => {
      playNavigationSound();
      stopLivingAtmosphere();
      stopWeekendAutoRotate();
      if (item.dataset.nav === 'today' && state.activeTab !== 'today') {
        // Returned to cinema screen: automatically advance to fresh scene
        weekendIndex = (weekendIndex + 1) % getCinemaScenes().length;
      }
      const navBar = dashContainer.querySelector('.comic-nav');
      const activeEl = dashContainer.querySelector('.comic-nav-item.active');
      if (navBar && activeEl && activeEl !== item) {
        const nRect = navBar.getBoundingClientRect();
        const aRect = activeEl.getBoundingClientRect();
        const tRect = item.getBoundingClientRect();
        const sX = aRect.left - nRect.left + aRect.width / 2;
        const sY = aRect.top - nRect.top + aRect.height / 2;
        const eX = tRect.left - nRect.left + tRect.width / 2;
        const eY = tRect.top - nRect.top + tRect.height / 2;
        triggerNavShoot(sX, sY, eX, eY);
      }
      // Reset vault filter state when leaving the vault tab
      if (state.activeTab === 'vault' && item.dataset.nav !== 'vault') {
        resetVaultState();
      }
      state.activeTab = item.dataset.nav;
      render();
    });
  });

  // Weekend Cinema: Tap anywhere on the card to advance manually with THWIP sound
  const weekendCard = dashContainer.querySelector('#cinema-weekend-card');
  if (weekendCard) {
    weekendCard.addEventListener('click', () => {
      advanceWeekendScene(true);
    });
  }

  // Section selector (header)
  const sectionSelect = dashContainer.querySelector('#section-select');
  if (sectionSelect) {
    sectionSelect.addEventListener('change', async () => {
      playNavigationSound();
      state.selectedSection = sectionSelect.value;
      localStorage.setItem('selected_section', state.selectedSection);
      const todayR = getTodayReminders(state.timetable, state.selectedSection);
      scheduleAll(todayR);
      render();

      // Sync choice to Firestore so cron knows the correct section
      const token = localStorage.getItem('fcm_token');
      if (token && state.selectedSection) {
        try {
          await saveTimetableToFirestore(token, state.selectedSection, state.timetable, state.chosenSubjects);
          console.log('[THWIP] Section change synced to Firestore');
        } catch (e) {
          console.warn('Failed to sync section to Firestore:', e);
        }
      }
    });
  }

  // Notification icon
  const notifIcon = dashContainer.querySelector('#notif-icon');
  if (notifIcon) {
    notifIcon.addEventListener('click', async () => {
      const result = await Notification.requestPermission?.();
      const msg = result === 'granted'
        ? (isVacationMode()
          ? 'Vacation pause active through 15 Jan — class alerts will auto-resume when college reopens! 🌴'
          : 'All systems go! 🕷️')
        : 'Please enable notifications in settings.';
      renderToast('Notifications', msg, isVacationMode() && result === 'granted' ? '🌴' : '🔔');
    });
  }

  // Mascot zone
  dashContainer.querySelectorAll('.mascot-zone').forEach(mascotZone => {
    if (mascotZone.children.length === 0) {
      const spriteToRender = mascotZone.dataset.sprite || ALL_SPRITES;
      const animToUse      = mascotZone.dataset.anim   || 'animate-float';
      renderSprite(mascotZone, spriteToRender, { anim: animToUse });
    }
  });

  // Upload zone
  wireUploadEvents();

  // Vault tab events — re-render vault in-place on filter changes
  if (state.activeTab === 'vault') {
    function rerenderVault() {
      const tabContent = dashContainer.querySelector('#tab-content');
      if (tabContent) {
        tabContent.innerHTML = renderVaultTab(state.selectedSection);
        wireVaultEvents(dashContainer, state.selectedSection, rerenderVault);
      }
    }
    wireVaultEvents(dashContainer, state.selectedSection, rerenderVault);
  }

  // Profile / Settings tab — mount cards & wire interactive controls
  if (state.activeTab === 'profile' || state.activeTab === 'upload') {
    wireSettingsTabEvents();
  }

  // Community tab — mount the feed
  if (state.activeTab === 'community') {
    const mount = dashContainer.querySelector('#community-mount');
    if (mount) mountCommunityFeed(mount);
  }

  // Tasks tab — mount Google Classroom feed
  if (state.activeTab === 'tasks') {
    const mount = dashContainer.querySelector('#classroom-mount');
    if (mount) mountClassroomFeed(mount);
  }

  // Settings icon — opens profile tab
  const settingsIcon = dashContainer.querySelector('#settings-icon');
  if (settingsIcon) {
    settingsIcon.addEventListener('click', () => {
      playNavigationSound();
      state.activeTab = 'profile';
      render();
    });
  }

}

function wireSettingsTabEvents() {
  const authMount  = dashContainer.querySelector('#auth-card-mount');
  const notifMount = dashContainer.querySelector('#notif-status-mount');
  if (authMount)  mountAuthCard(authMount);
  if (notifMount) mountNotifStatusCard(notifMount);

  // Tab tour replay button
  const btnReplayTour = dashContainer.querySelector('#btn-replay-tab-tour');
  if (btnReplayTour) {
    btnReplayTour.addEventListener('click', () => {
      playNavigationSound();
      localStorage.setItem('tab_tour_active', 'true');
      ['today', 'week', 'vault', 'community', 'tasks', 'upload', 'profile'].forEach(t => {
        localStorage.removeItem(`tab_guide_seen_${t}`);
      });
      maybeShowTabTip('upload', true);
    });
  }

  // Nav-sound mute toggle
  const navToggle = dashContainer.querySelector('#nav-sound-toggle');
  if (navToggle) {
    navToggle.addEventListener('change', () => {
      const nowMuted = !navToggle.checked;
      if (nowMuted) {
        localStorage.setItem('nav_sound_muted', '1');
      } else {
        localStorage.removeItem('nav_sound_muted');
        playNavigationSound();
      }
      const tabContent = dashContainer.querySelector('#tab-content');
      if (tabContent) {
        tabContent.innerHTML = renderSettingsTab();
        wireSettingsTabEvents();
        wireUploadEvents();
      }
    });
  }

  // Community notifs toggle
  const communityToggle = dashContainer.querySelector('#community-notif-toggle');
  if (communityToggle) {
    communityToggle.addEventListener('change', async () => {
      const enabled = communityToggle.checked;
      localStorage.setItem('community_notifs', enabled ? '1' : '0');
      const tabContent = dashContainer.querySelector('#tab-content');
      if (tabContent) {
        tabContent.innerHTML = renderSettingsTab();
        wireSettingsTabEvents();
        wireUploadEvents();
      }
      try {
        await updateCommunityNotifsPreference(enabled);
      } catch (_) {
        renderToast(
          enabled ? '🔔 Notifs ON' : '🔕 Notifs OFF',
          'Saved locally. Will sync to Firestore on next timetable upload.',
          '⚠️', 5000
        );
      }
    });
  }
}

function wireUploadEvents() {
  const fileInput = dashContainer.querySelector('#xlsx-file-input');
  const uploadZone = dashContainer.querySelector('#upload-zone');

  if (!fileInput || !uploadZone) return;

  // Drag and drop
  uploadZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadZone.classList.add('drag-over');
  });
  uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('drag-over'));
  uploadZone.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadZone.classList.remove('drag-over');
    const file = e.dataTransfer.files[0];
    if (file) processFile(file);
  });

  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    if (file) processFile(file);
  });

  // Post-parse section load
  const btnLoad = dashContainer.querySelector('#btn-load-section');
  if (btnLoad) {
    btnLoad.addEventListener('click', () => {
      const sel = dashContainer.querySelector('#post-parse-section');
      if (sel && sel.value) {
        const chosenSec = sel.value;
        // Show subject picker modal so user can customise for the new timetable
        showSubjectPickerModal(chosenSec, async (chosenSubjs) => {
          state.chosenSubjects = chosenSubjs;
          if (chosenSubjs) localStorage.setItem('chosen_subjects', JSON.stringify(chosenSubjs));
          else             localStorage.removeItem('chosen_subjects');

          state.selectedSection = chosenSec;
          localStorage.setItem('selected_section', chosenSec);
          state.activeTab = 'today';

          // Always fetch/confirm the FCM token at save time — don't rely on localStorage
          // being populated yet, since the token fetch in processFile() is async and may
          // not have completed by the time the user confirms their section here.
          let saveKey;
          try {
            saveKey = await requestFCMToken();
            if (saveKey) {
              localStorage.setItem('fcm_token', saveKey);
              initForegroundMessages(renderToast);
            }
          } catch (_) {}
          // Fall back to cached token, then dev_ placeholder (iOS/blocked notifications)
          saveKey = saveKey
            || localStorage.getItem('fcm_token')
            || localStorage.getItem('device_id')
            || (() => {
              const id = 'dev_' + Math.random().toString(36).slice(2) + Date.now();
              localStorage.setItem('device_id', id);
              return id;
            })();

          if (state.timetable.length) {
            saveTimetableToFirestore(saveKey, chosenSec, state.timetable, chosenSubjs, localStorage.getItem('user_name'))
              .catch(e => console.warn('[THWIP] Firestore save failed:', e));
          }

          const todayR = filterSubjects(getTodayReminders(state.timetable, state.selectedSection));
          scheduleAll(todayR);
          renderToast('THWIP! 🕷️', `${chosenSec} loaded! ${todayR.length} classes today.`, '📅');
          render();
        });

      } else {
        renderToast('Oops!', 'Please select your section first!', '⚠️');
      }
    });
  }
}

/* ── Subject Picker Modal (shown after section selection in Upload tab) ── */
function showSubjectPickerModal(section, onDone) {
  const subjects = detectSubjectsForSection(state.timetable, section);
  if (!subjects.length) { onDone(null); return; }  // no subjects? skip modal

  // Initialize choices: regular subjects use defaultOn; choice groups default to null (none)
  let choices = [];
  for (const s of subjects) {
    if (s.type === 'subject' && s.defaultOn) {
      choices.push(s.subject);
    }
  }

  function countLabel() {
    const subjectCount   = subjects.filter(s => s.type === 'subject' && choices.includes(s.subject)).length;
    const totalGroups    = subjects.filter(s => s.type === 'choice_group').length;
    const pickedGroups   = subjects.filter(s => s.type === 'choice_group' && s.choices.some(c => choices.includes(c))).length;
    const groupLabel     = totalGroups ? ` · ${pickedGroups}/${totalGroups} elective${totalGroups !== 1 ? 's' : ''} chosen` : '';
    return `${subjectCount} subject${subjectCount !== 1 ? 's' : ''} active${groupLabel}`;
  }

  function buildList() {
    return subjects.map(s => {

      /* ── Regular toggle subject ── */
      if (!s.type || s.type === 'subject') {
        const isOn = choices.includes(s.subject);
        let tag = '';
        if (s.isMinor)    tag = `<span style="background:var(--red);color:#fff;font-size:0.5rem;padding:1px 4px;border:1px solid var(--ink);margin-left:4px">MINOR</span>`;
        else if (s.isOE)  tag = `<span style="background:var(--yellow);color:var(--ink);font-size:0.5rem;padding:1px 4px;border:1px solid var(--ink);margin-left:4px">OE</span>`;
        else if (s.isMDC) tag = `<span style="background:var(--yellow);color:var(--ink);font-size:0.5rem;padding:1px 4px;border:1px solid var(--ink);margin-left:4px">MDC</span>`;
        return `
          <div class="subj-modal-row" data-subj="${s.subject.replace(/"/g,'&quot;')}"
               style="display:flex;align-items:center;gap:10px;padding:10px 12px;
                      border:3px solid var(--ink);cursor:pointer;
                      background:${isOn ? 'var(--blue)' : 'var(--white)'};
                      box-shadow:3px 3px 0 var(--ink);user-select:none;">
            <span style="font-size:1.2rem">${isOn ? '\u2705' : '\u2B1C'}</span>
            <div style="flex:1;min-width:0">
              <div class="font-bangers" style="font-size:0.9rem;color:${isOn ? 'white' : 'var(--ink)'}">${s.subject}${tag}</div>
              ${s.rawCell && s.rawCell !== s.subject ? `<div class="font-comic" style="font-size:0.63rem;color:${isOn ? 'rgba(255,255,255,0.75)' : 'var(--ink-mid)'};word-break:break-word">${s.rawCell}</div>` : ''}
            </div>
          </div>`;
      }

      /* ── Elective choice group ── */
      if (s.type === 'choice_group') {
        const currentPick = s.choices.find(c => choices.includes(c)) || null;
        const encodedChoices = JSON.stringify(s.choices).replace(/"/g, '&quot;');
        const noneActive = currentPick === null;
        return `
          <div style="border:3px solid var(--ink);box-shadow:3px 3px 0 var(--ink);padding:10px 12px;background:var(--paper);">
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">
              <span style="font-size:0.62rem;background:var(--ink);color:var(--yellow);padding:2px 7px;font-family:Bangers,cursive;letter-spacing:0.1em">ELECTIVE SLOT</span>
              <span class="font-comic" style="font-size:0.68rem;color:var(--ink-mid)">— pick ONE you attend, or NONE:</span>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              ${s.choices.map(c => {
                const picked = c === currentPick;
                return `<button class="modal-choice-btn"
                                data-group-choices="${encodedChoices}"
                                data-choice="${c.replace(/"/g,'&quot;')}"
                                style="padding:7px 12px;border:2px solid var(--ink);
                                       background:${picked ? 'var(--red)' : 'var(--white)'};
                                       color:${picked ? 'white' : 'var(--ink)'};
                                       font-family:Bangers,cursive;font-size:0.88rem;letter-spacing:0.05em;
                                       cursor:pointer;
                                       box-shadow:${picked ? '3px 3px 0 var(--ink)' : '1px 1px 0 var(--ink)'};">${c}</button>`;
              }).join('')}
              <button class="modal-choice-btn"
                      data-group-choices="${encodedChoices}"
                      data-choice="__none__"
                      style="padding:7px 12px;border:2px solid var(--ink);
                             background:${noneActive ? 'var(--ink)' : 'var(--white)'};
                             color:${noneActive ? 'var(--yellow)' : 'var(--ink)'};
                             font-family:Bangers,cursive;font-size:0.88rem;letter-spacing:0.05em;
                             cursor:pointer;
                             box-shadow:${noneActive ? '3px 3px 0 var(--ink)' : '1px 1px 0 var(--ink)'};">NONE</button>
            </div>
            <div class="font-comic" style="font-size:0.6rem;color:var(--ink-mid);margin-top:6px;word-break:break-word">${s.rawCell}</div>
          </div>`;
      }

      return '';
    }).join('');
  }

  const overlay = document.createElement('div');
  overlay.id = 'subj-modal-overlay';
  overlay.innerHTML = `
    <div style="position:fixed;inset:0;background:rgba(0,0,0,0.75);z-index:2000;display:flex;align-items:flex-end">
      <div style="background:var(--paper);border-top:4px solid var(--ink);width:100%;max-height:82vh;display:flex;flex-direction:column">
        <div style="padding:14px 16px 0">
          <div class="font-bangers" style="font-size:1.25rem;letter-spacing:0.08em">PICK YOUR SUBJECTS!</div>
          <div class="font-comic" style="font-size:0.73rem;color:var(--ink-mid);margin-top:2px">
            Toggle OFF subjects you don't attend. For <strong>elective slots</strong>, pick the ONE you're enrolled in — or tap <strong>NONE</strong> if you attend neither.
          </div>
        </div>
        <div id="subj-modal-list" style="overflow-y:auto;flex:1;padding:12px 16px;display:flex;flex-direction:column;gap:8px">
          ${buildList()}
        </div>
        <div style="padding:12px 16px;border-top:2px solid var(--ink-light)">
          <div id="subj-modal-count" class="caption-box blue" style="font-size:0.7rem;text-align:center;margin-bottom:10px">
            ${countLabel()}
          </div>
          <div style="display:flex;gap:8px">
            <button class="btn-comic" id="subj-modal-skip" style="flex:0.5;font-size:0.8rem">SKIP →</button>
            <button class="btn-comic red" id="subj-modal-confirm" style="flex:1">✅ CONFIRM SUBJECTS!</button>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  function wireModalToggles() {
    // Replace all interactive elements with fresh clones (remove stale listeners)
    overlay.querySelectorAll('.subj-modal-row, .modal-choice-btn').forEach(el => {
      el.replaceWith(el.cloneNode(true));
    });

    // Regular toggle rows
    overlay.querySelectorAll('.subj-modal-row').forEach(row => {
      row.addEventListener('click', () => {
        playNavigationSound();
        const subj = row.dataset.subj;
        if (choices.includes(subj)) choices = choices.filter(s => s !== subj);
        else choices.push(subj);
        overlay.querySelector('#subj-modal-list').innerHTML = buildList();
        overlay.querySelector('#subj-modal-count').textContent = countLabel();
        wireModalToggles();
      });
    });

    // Elective choice buttons — pick ONE or NONE per group
    overlay.querySelectorAll('.modal-choice-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        playNavigationSound();
        let groupChoices;
        try { groupChoices = JSON.parse(btn.dataset.groupChoices); } catch { return; }
        const picked = btn.dataset.choice;
        // Always remove any existing pick for this group first
        choices = choices.filter(s => !groupChoices.includes(s));
        // If "NONE" was clicked (or clicking already-active btn), leave group unchecked
        if (picked !== '__none__') {
          choices.push(picked);
        }
        overlay.querySelector('#subj-modal-list').innerHTML = buildList();
        overlay.querySelector('#subj-modal-count').textContent = countLabel();
        wireModalToggles();
      });
    });
  }
  wireModalToggles();

  overlay.querySelector('#subj-modal-confirm').addEventListener('click', () => {
    playNavigationSound();
    overlay.remove();
    onDone(choices.length > 0 ? choices : null);
  });
  overlay.querySelector('#subj-modal-skip').addEventListener('click', () => {
    playNavigationSound();
    overlay.remove();
    onDone(null);
  });
}

async function processFile(file) {
  const statusEl = dashContainer.querySelector('#parse-status');
  const postParse = dashContainer.querySelector('#post-parse');

  // Extract semester/batch info from filename e.g. "2023 Batch Timetable 7th Sem w.e.f..."
  function extractSemInfo(filename) {
    const semMatch = filename.match(/(\d+(?:st|nd|rd|th)\s*Sem(?:ester)?)/i);
    const batchMatch = filename.match(/(\d{4})\s*Batch/i);
    const sem   = semMatch   ? semMatch[1]   : null;
    const batch = batchMatch ? batchMatch[1] : null;
    if (sem && batch) return `${batch} Batch · ${sem}`;
    if (sem)   return sem;
    if (batch) return `${batch} Batch`;
    return null;
  }

  const semInfo = extractSemInfo(file.name);

  if (statusEl) {
    statusEl.innerHTML = `
      <div class="caption-box blue" style="font-size:0.75rem">PARSING: ${file.name}</div>
      <div class="font-comic" style="font-size:0.8rem;margin-top:4px;color:var(--ink-mid)">Spinning webs... 🕷️</div>
    `;
  }

  try {
    const buf = await file.arrayBuffer();

    // Dynamic import of parser — SheetJS lazy-loads inside parseXLSX on first call
    const { parseXLSX } = await import('./xlsx-parser.js');
    const { sections, timetable } = await parseXLSX(buf);

    state.timetable = timetable;
    state.sections  = sections;
    // Clear old subject choices — new timetable = new subjects
    state.chosenSubjects = null;
    localStorage.removeItem('chosen_subjects');

    // ── Bug 1 fix: write hasCompletedOnboarding BEFORE anything else ──
    // app.js reads this key on every boot. Setting it here (immediately after a
    // successful parse) guarantees that on any subsequent page load or refresh
    // the user lands directly on the dashboard without going through onboarding.
    try {
      localStorage.setItem('hasCompletedOnboarding', 'true');
      localStorage.setItem('timetable_data',     JSON.stringify(timetable));
      localStorage.setItem('timetable_sections', JSON.stringify(sections));
      // Persist the currently selected section too, so restoreState() can match it
      if (state.selectedSection) {
        localStorage.setItem('selected_section', state.selectedSection);
      }
    } catch (e) {
      console.warn('[THWIP] Storage quota exceeded, persistence skipped:', e);
    }

    if (statusEl) {
      const semLabel = semInfo ? `<strong>${semInfo}</strong> · ` : '';
      statusEl.innerHTML = `
        <div class="caption-box" style="background:var(--blue);color:var(--white);font-size:0.75rem">
          ✅ PARSED! ${semLabel}${sections.length} sections · ${timetable.length} total slots
        </div>
      `;
    }

    // Update the speech bubble with semester info if available
    const bubble = dashContainer.querySelector('.speech-bubble');
    if (bubble && semInfo) {
      bubble.innerHTML = `Loaded your <strong>${semInfo} timetable</strong> — now pick your section below! 🕷️`;
    }

    // Populate section dropdown
    if (postParse) {
      postParse.classList.remove('hidden');
      const sel = postParse.querySelector('#post-parse-section');
      if (sel) {
        sel.innerHTML = `<option value="">-- SELECT YOUR SECTION --</option>` +
          sections.map(s => `<option value="${s}">${s}</option>`).join('');
      }
    }

    // ── FCM: Always get a fresh/validated token from Firebase SDK ──
    // We only cache the token here. The actual Firestore save (with correct
    // section + chosenSubjects) happens after the user confirms in the modal.
    (async () => {
      try {
        const cachedToken = localStorage.getItem('fcm_token');
        const freshToken  = await requestFCMToken();

        if (freshToken) {
          initForegroundMessages(renderToast);
          if (freshToken !== cachedToken) {
            localStorage.setItem('fcm_token', freshToken);
            console.log('[THWIP] FCM token cached for later Firestore save.');
          }
          if (!cachedToken) {
            renderToast('THWIP! Notifications ready 🕷️', 'Pick your section to arm push reminders!', '🔔', 6000);
          }
        } else if (!cachedToken) {
          renderToast('Notifications blocked', 'Enable notifications in browser settings to get class reminders.', '⚠️', 6000);
        }
      } catch (fcmErr) {
        console.warn('[THWIP] FCM token error during file upload:', fcmErr);
      }
    })();
  } catch (err) {
    if (statusEl) {
      statusEl.innerHTML = `
        <div class="caption-box red" style="font-size:0.75rem">❌ ERROR: ${err.message}</div>
      `;
    }
    renderToast('Parse Error', err.message, '❌');
  }
}

/**
 * ComicDashboard Component
 * Main dashboard rendered in comic panel grid layout.
 * Panels: Clock | Next-Up Hero | Today's Missions | Upload | Week View
 */

import { renderSprite, transitionSprite } from './sprite.js';
import { getTodayReminders, getWeekReminders } from './xlsx-parser.js';
import { scheduleAll, getNextReminder, isPast, renderToast } from './notifications.js';
import { requestFCMToken, saveTimetableToFirestore, initForegroundMessages } from './firebase-config.js';

const DAY_NAMES  = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT  = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

/* State */
let state = {
  timetable: [],
  sections: [],
  selectedSection: null,
  activeTab: 'today', // 'today' | 'week' | 'upload'
};

let clockInterval = null;
let dashContainer = null;

/* ── Entry point ── */

export function initDashboard(container, appState) {
  dashContainer = container;
  if (appState) {
    state.timetable  = appState.timetable  || [];
    state.sections   = appState.sections   || [];
    state.selectedSection = appState.selectedSection || state.sections[0] || null;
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
  const todayR = state.selectedSection
    ? getTodayReminders(state.timetable, state.selectedSection)
    : [];
  const nextUp = getNextReminder(todayR);

  dashContainer.innerHTML = `
    <div id="dashboard-screen" class="screen active halftone-bg" style="flex-direction:column;min-height:100vh;background:var(--paper);">

      <!-- ── TOP STRIP: Title ── -->
      <div style="background:var(--red);border-bottom:var(--border-thick);padding:10px 14px;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:50;">
        <div>
          <div class="font-bangers text-white" style="font-size:1.8rem;letter-spacing:0.06em;line-height:1">WEB SLINGER</div>
          <div class="font-bangers text-yellow" style="font-size:0.75rem;letter-spacing:0.2em">REMINDER BUDDY</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <button id="btn-test-push" class="font-bangers" style="background:var(--yellow);color:var(--ink);border:2px solid var(--ink);padding:4px 8px;font-size:0.85rem;cursor:pointer;box-shadow:2px 2px 0 var(--ink);border-radius:4px;" title="Test Push Notification">
            🕷️ TEST NOTIF
          </button>
          <div id="header-clock" class="font-bangers text-white" style="font-size:1.3rem;letter-spacing:0.1em"></div>
          <div id="notif-icon" title="Notifications" style="cursor:pointer;font-size:1.4rem">🔔</div>
        </div>
      </div>

      <!-- ── SECTION SELECTOR ── -->
      ${renderSectionSelector()}

      <!-- ── TAB SWITCHER ── -->
      ${renderTabs()}

      <!-- ── MAIN CONTENT (swapped by tab) ── -->
      <div id="tab-content" style="flex:1;display:flex;flex-direction:column;gap:var(--panel-gap);padding:var(--panel-gap);background:var(--ink);">
        ${renderTabContent(state.activeTab, todayR, nextUp)}
      </div>

      <!-- ── BOTTOM NAV ── -->
      ${renderNav()}

    </div>
  `;

  // Wire events
  wireEvents();

  // Start clock
  if (clockInterval) clearInterval(clockInterval);
  updateClock();
  clockInterval = setInterval(updateClock, 30000);

  // Render mascot sprite
  const mascotZone = dashContainer.querySelector('#mascot-zone');
  if (mascotZone) {
    const sprite = nextUp ? 'swing1' : (todayR.length === 0 ? 'upside_down' : 'swing2');
    renderSprite(mascotZone, sprite, { anim: 'animate-float' });
  }
}

/* ── Section Selector ── */
function renderSectionSelector() {
  if (state.sections.length === 0) return '';
  return `
    <div style="border-bottom:var(--border);padding:8px 12px;background:var(--paper-dark);display:flex;align-items:center;gap:10px;">
      <span class="font-bangers" style="font-size:0.9rem;white-space:nowrap">YOUR SECTION:</span>
      <select class="select-comic" id="section-select" style="flex:1">
        <option value="">-- SELECT --</option>
        ${state.sections.map(s => `
          <option value="${s}" ${s === state.selectedSection ? 'selected' : ''}>${s}</option>
        `).join('')}
      </select>
    </div>
  `;
}

/* ── Tabs ── */
function renderTabs() {
  const tabs = [
    { id: 'today', icon: '📅', label: "TODAY'S MISSIONS" },
    { id: 'week',  icon: '🗓️', label: 'FULL WEEK'        },
    { id: 'upload',icon: '📂', label: 'LOAD TT'          },
  ];
  return `
    <div style="display:flex;border-bottom:var(--border-thick);background:var(--paper);">
      ${tabs.map(t => `
        <button class="btn-tab font-bangers ${state.activeTab === t.id ? 'active' : ''}"
                data-tab="${t.id}"
                style="flex:1;padding:8px 4px;border:none;border-right:3px solid var(--ink);
                       background:${state.activeTab === t.id ? 'var(--red)' : 'transparent'};
                       color:${state.activeTab === t.id ? 'var(--white)' : 'var(--ink)'};
                       font-size:0.7rem;letter-spacing:0.05em;cursor:pointer;
                       font-family:Bangers,cursive;">
          ${t.icon}<br>${t.label}
        </button>
      `).join('')}
    </div>
  `;
}

/* ── Tab Content ── */
function renderTabContent(tab, todayR, nextUp) {
  if (tab === 'today') return renderTodayTab(todayR, nextUp);
  if (tab === 'week')  return renderWeekTab();
  if (tab === 'upload') return renderUploadTab();
  return '';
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
        <div id="mascot-zone" class="sprite-wrap" style="height:220px"></div>
      </div>
    `;
  }

  if (today.getDay() === 0 || today.getDay() === 6) {
    return `
      <div class="panel panel-paper" style="padding:20px;text-align:center">
        <div class="action-burst" style="font-size:3rem">WEEKEND!</div>
        <div class="speech-bubble" style="margin:16px auto;max-width:260px">
          No classes today, hero! Go catch some Z's... or crime. Your call. 🕷️
        </div>
        <div id="mascot-zone" class="sprite-wrap" style="height:220px"></div>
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
      <div id="mascot-zone" class="sprite-wrap" style="height:90px;width:80px"></div>
    </div>

    <!-- Next Up hero panel -->
    ${nextUp ? `
      <div class="panel" style="background:var(--red);padding:12px;position:relative;overflow:hidden;">
        <div class="action-lines" style="opacity:0.15"></div>
        <div class="caption-box" style="font-size:0.65rem;margin-bottom:8px">NEXT MISSION</div>
        <div class="next-badge" style="margin-bottom:6px">⚡ UP NEXT — ${nextUp.timeLabel}</div>
        <div class="font-bangers text-white" style="font-size:2.2rem;letter-spacing:0.04em;line-height:1">
          ${nextUp.subject}
        </div>
        <div class="font-comic text-white" style="font-size:0.82rem;opacity:0.9;margin-top:2px">
          ${nextUp.isLab ? '🧪 Lab • ' : '📚 Class • '} Room: ${nextUp.room || 'TBA'}
        </div>
        <div class="speech-bubble right" style="position:absolute;bottom:10px;right:10px;font-size:0.75rem;max-width:160px;z-index:10">
          Reminder fires at ${formatReminderTime(nextUp)}! 🔔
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

    <!-- ⚡ 1-Tap Test Notification Panel -->
    <div style="background:var(--yellow);border:var(--border);padding:8px 12px;text-align:center;">
      <button id="btn-test-push" class="font-bangers" style="width:100%;background:var(--red);color:white;border:3px solid var(--ink);padding:10px;font-size:1.2rem;letter-spacing:0.05em;cursor:pointer;box-shadow:3px 3px 0 var(--ink);text-transform:uppercase;">
        ⚡ TEST PUSH NOTIFICATION (THWIP! 🕷️)
      </button>
    </div>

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
  const done = isPast(r);
  // Use rawCell (full untruncated cell text) for display.
  // r.subject is only the short label used for notification titles.
  const displayText = r.rawCell || r.subject;
  return `
    <div class="reminder-panel ${isNext ? 'next-up' : ''} ${done ? 'done' : ''}" data-time="${r.timeLabel}">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
        <div style="flex:1;min-width:0;">
          <!-- Subject badge: short label for quick scan -->
          <div class="subject-tag" style="word-break:break-word;overflow-wrap:anywhere;white-space:normal;">
            ${r.isLab ? '🧪 ' : '📚 '}${r.subject}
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
        <div style="text-align:right;min-width:54px;flex-shrink:0;">
          ${isNext ? '<div class="next-badge" style="margin-bottom:4px">NEXT</div>' : ''}
          ${done ? '<div style="font-size:0.7rem;color:var(--ink-mid);font-weight:700">DONE ✓</div>' : ''}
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

  const weekR = getWeekReminders(state.timetable, state.selectedSection);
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
                      <div class="font-bangers" style="font-size:1rem">${r.isLab ? '🧪 ' : ''}${r.subject}</div>
                      <!-- Full cell text with word-wrap so multi-class strings don't overflow -->
                      <div class="font-comic" style="
                        font-size:0.72rem;
                        color:var(--ink-mid);
                        margin-top:2px;
                        word-break:break-word;
                        overflow-wrap:anywhere;
                        white-space:normal;
                        line-height:1.4;
                      ">${r.rawCell || r.room || ''}</div>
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

/* ── UPLOAD TAB ── */
function renderUploadTab() {
  return `
    <div class="panel panel-paper" style="padding:16px;position:relative;overflow:hidden">
      <div class="action-lines-dark action-lines" style="opacity:0.05;position:absolute;inset:0"></div>

      <!-- Mascot + speech bubble -->
      <div style="display:flex;align-items:flex-end;gap:12px;margin-bottom:16px;position:relative;z-index:5">
        <div id="mascot-zone" class="sprite-wrap" style="height:120px;width:100px;flex-shrink:0"></div>
        <div class="speech-bubble" style="font-size:0.82rem;margin-bottom:20px">
          Drop your <strong>5th Sem timetable .xlsx</strong> and I'll web-sling your schedule into shape!
        </div>
      </div>

      <!-- Upload zone -->
      <div class="upload-zone" id="upload-zone">
        <input type="file" id="xlsx-file-input" accept=".xlsx,.xls" aria-label="Upload timetable XLSX file">
        <div style="font-size:2.5rem;margin-bottom:8px">📂</div>
        <div class="font-bangers" style="font-size:1.2rem;letter-spacing:0.05em">DROP .XLSX HERE</div>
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

    <!-- File path shortcut -->
    <div class="panel panel-paper" style="padding:12px">
      <div class="caption-box" style="font-size:0.65rem;margin-bottom:8px">QUICK TIP</div>
      <div class="font-comic" style="font-size:0.8rem;line-height:1.5">
        Your timetable file is already downloaded!<br>
        <strong>Look for:</strong> "2024 Batch Timetable 5th Sem..."
      </div>
    </div>
  `;
}

/* ── Nav ── */
function renderNav() {
  const items = [
    { id: 'today', icon: '📅', label: "TODAY" },
    { id: 'week',  icon: '🗓️', label: 'WEEK'  },
    { id: 'upload',icon: '📂', label: 'UPLOAD' },
  ];
  return `
    <div class="comic-nav">
      ${items.map(i => `
        <div class="comic-nav-item ${state.activeTab === i.id ? 'active' : ''}" data-nav="${i.id}">
          <span class="nav-icon">${i.icon}</span>
          <span>${i.label}</span>
        </div>
      `).join('')}
    </div>
  `;
}

/* ── Helpers ── */
function formatReminderTime(r) {
  const h = r.hour;
  const m = r.minute - 5;
  const actualH = m < 0 ? h - 1 : h;
  const actualM = m < 0 ? 60 + m : m;
  const ampm = actualH >= 12 ? 'PM' : 'AM';
  const displayH = actualH > 12 ? actualH - 12 : actualH || 12;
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
  const headerClock = document.getElementById('header-clock');
  if (headerClock) headerClock.textContent = timeStr;
}

function updateNextUp() {
  // Re-render today tab if active
  if (state.activeTab === 'today' && dashContainer) {
    const todayR = getTodayReminders(state.timetable, state.selectedSection);
    const nextUp = getNextReminder(todayR);
    const tabContent = dashContainer.querySelector('#tab-content');
    if (tabContent) {
      tabContent.innerHTML = renderTodayTab(todayR, nextUp);
      const mascotZone = tabContent.querySelector('#mascot-zone');
      if (mascotZone) {
        renderSprite(mascotZone, nextUp ? 'swing1' : 'swing2', { anim: 'animate-float' });
      }
      updateClock();
    }
  }
}

/* ── Wire Events ── */
function wireEvents() {
  // Tab switcher (top)
  dashContainer.querySelectorAll('.btn-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeTab = btn.dataset.tab;
      render();
    });
  });

  // Bottom nav
  dashContainer.querySelectorAll('.comic-nav-item').forEach(item => {
    item.addEventListener('click', () => {
      state.activeTab = item.dataset.nav;
      render();
    });
  });

  // Section selector (header)
  const sectionSelect = dashContainer.querySelector('#section-select');
  if (sectionSelect) {
    sectionSelect.addEventListener('change', () => {
      state.selectedSection = sectionSelect.value;
      localStorage.setItem('selected_section', state.selectedSection);
      const todayR = getTodayReminders(state.timetable, state.selectedSection);
      scheduleAll(todayR);
      render();
    });
  }

  // 🕷️ TEST NOTIFICATION BUTTON (1-Tap Test)
  const btnTestPush = dashContainer.querySelector('#btn-test-push');
  if (btnTestPush) {
    btnTestPush.addEventListener('click', async () => {
      try {
        renderToast('Testing Notifications... 🕷️', 'Acquiring token & sending test alert in 3s!', '🔔', 3000);
        const token = await requestFCMToken();
        if (token) {
          localStorage.setItem('fcm_token', token);
          if (state.selectedSection && state.timetable.length > 0) {
            saveTimetableToFirestore(token, state.selectedSection, state.timetable).catch(() => {});
          }
          // Schedule a 3-second delayed native notification so user can test background alerts
          setTimeout(() => {
            if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
              navigator.serviceWorker.ready.then(reg => {
                reg.showNotification('THWIP! 🕷️ (Test Alert)', {
                  body: 'ADS · Room NB 311\nClass starting in 10 minutes!',
                  icon: './crouch.png',
                  badge: './crouch.png',
                  tag: 'thwip-test-notif',
                  requireInteraction: true,
                });
              });
            } else if (Notification.permission === 'granted') {
              new Notification('THWIP! 🕷️ (Test Alert)', {
                body: 'ADS · Room NB 311\nClass starting in 10 minutes!',
                icon: './crouch.png'
              });
            }
          }, 3000);

          renderToast('THWIP! Active! 🕷️', 'MINIMIZE APP NOW! Notification pops up in 3 seconds.', '✅', 6000);
        } else {
          renderToast('Notifications Blocked ⚠️', 'Please allow notification permission in your browser settings.', '❌', 5000);
        }
      } catch (err) {
        console.error('[THWIP] Notif test error:', err);
        renderToast('Notif Error', err.message, '❌', 5000);
      }
    });
  }

  // Notification icon
  const notifIcon = dashContainer.querySelector('#notif-icon');
  if (notifIcon) {
    notifIcon.addEventListener('click', async () => {
      const result = await Notification.requestPermission?.();
      renderToast('Notifications', result === 'granted' ? 'All systems go! 🕷️' : 'Please enable notifications in settings.', '🔔');
    });
  }

  // Mascot zone
  const mascotZone = dashContainer.querySelector('#mascot-zone');
  if (mascotZone && mascotZone.children.length === 0) {
    const todayR = getTodayReminders(state.timetable, state.selectedSection || '');
    const nextUp = getNextReminder(todayR);
    const sprite = nextUp ? 'swing1' : (todayR.length === 0 ? 'upside_down' : 'swing2');
    renderSprite(mascotZone, sprite, { anim: 'animate-float' });
  }

  // Upload zone
  wireUploadEvents();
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
        state.selectedSection = sel.value;
        localStorage.setItem('selected_section', sel.value);
        state.activeTab = 'today';
        const todayR = getTodayReminders(state.timetable, state.selectedSection);
        scheduleAll(todayR);
        renderToast('THWIP! 🕷️', `${sel.value} loaded! ${todayR.length} classes today.`, '📅');
        render();
      } else {
        renderToast('Oops!', 'Please select your section first!', '⚠️');
      }
    });
  }
}

async function processFile(file) {
  const statusEl = dashContainer.querySelector('#parse-status');
  const postParse = dashContainer.querySelector('#post-parse');

  if (statusEl) {
    statusEl.innerHTML = `
      <div class="caption-box blue" style="font-size:0.75rem">PARSING: ${file.name}</div>
      <div class="font-comic" style="font-size:0.8rem;margin-top:4px;color:var(--ink-mid)">Spinning webs... 🕷️</div>
    `;
  }

  try {
    const buf = await file.arrayBuffer();

    // Dynamic import of parser (app.js wires the global parseXLSX)
    const { parseXLSX } = await import('./xlsx-parser.js');
    const { sections, timetable } = parseXLSX(buf);

    state.timetable = timetable;
    state.sections  = sections;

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
      statusEl.innerHTML = `
        <div class="caption-box" style="background:var(--blue);color:var(--white);font-size:0.75rem">
          ✅ PARSED! Found ${sections.length} sections · ${timetable.length} total slots
        </div>
      `;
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

    // ── FCM: Request permission, generate token, persist to Firestore ──
    // Runs after a successful XLSX parse. Non-blocking — failures are toasted
    // but do NOT interrupt the timetable load or the comic dashboard flow.
    (async () => {
      try {
        // Update status to show FCM step
        if (statusEl) {
          const fcmEl = document.createElement('div');
          fcmEl.className = 'caption-box mt-2';
          fcmEl.style.cssText = 'font-size:0.7rem;background:var(--ink);color:var(--yellow)';
          fcmEl.textContent = '🔔 Activating push notifications…';
          statusEl.appendChild(fcmEl);
        }

        const token = await requestFCMToken();

        if (token) {
          // Register foreground message handler so in-app toasts show up
          initForegroundMessages(renderToast);

          // Persist token + timetable to Firestore
          const sectionToSave = state.selectedSection || (sections.length > 0 ? sections[0] : 'unknown');
          await saveTimetableToFirestore(token, sectionToSave, timetable);

          renderToast(
            'THWIP! Notifications Active! 🕷️',
            `Push reminders armed for ${sectionToSave}. You'll get a notification 10 min before each class!`,
            '🔔',
            8000
          );

          // Cache token for re-use (e.g. section changes)
          localStorage.setItem('fcm_token', token);

          if (statusEl) {
            const doneEl = document.createElement('div');
            doneEl.className = 'caption-box mt-1';
            doneEl.style.cssText = 'font-size:0.7rem;background:#2E7D32;color:#fff';
            doneEl.textContent = '✅ Push notifications active!';
            statusEl.appendChild(doneEl);
          }

        } else {
          // Permission denied or token unavailable — inform but don't block
          renderToast(
            'Notifications blocked',
            'Enable notifications in your browser settings to get class reminders.',
            '⚠️',
            6000
          );
        }

      } catch (fcmErr) {
        console.error('[THWIP] FCM/Firestore error:', fcmErr);
        renderToast(
          'Reminder sync failed',
          `Could not activate push notifications: ${fcmErr.message}. Timetable is still saved locally.`,
          '❌',
          7000
        );
      }
    })(); // IIFE — fire-and-forget, does not block UI
  } catch (err) {
    if (statusEl) {
      statusEl.innerHTML = `
        <div class="caption-box red" style="font-size:0.75rem">❌ ERROR: ${err.message}</div>
      `;
    }
    renderToast('Parse Error', err.message, '❌');
  }
}

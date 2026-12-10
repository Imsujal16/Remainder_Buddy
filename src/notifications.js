/**
 * Notification Engine
 * - Requests browser notification permission
 * - Schedules reminders 10 minutes before each class
 * - Manages timers and deduplication
 * - In-app toast system for when the app is open
 */

const REMINDER_OFFSET_MINUTES = 10; // Fire 10 minutes before class
const VACATION_START_MS = Date.parse('2026-12-10T00:00:00+05:30');
const VACATION_END_MS   = Date.parse('2027-01-16T00:00:00+05:30'); // Exclusive -> active through 15 Jan 2027 IST

function isVacationMode(now = new Date()) {
  const ms = now.getTime();
  return ms >= VACATION_START_MS && ms < VACATION_END_MS;
}

let scheduledTimers = []; // { id, timerId }
let toastContainer = null;

/* ── Toast System ──────────────────────────────────────────── */

function initToasts() {
  toastContainer = document.getElementById('toast-container');
  if (!toastContainer) {
    toastContainer = document.createElement('div');
    toastContainer.id = 'toast-container';
    toastContainer.className = 'toast-container';
    document.body.appendChild(toastContainer);
  }
}

function renderToast(title, message, icon = '🕷️', duration = 5000) {
  if (!toastContainer) initToasts();

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `
    <span class="toast-icon">${icon}</span>
    <div class="toast-body">
      <div class="toast-title">${title}</div>
      <div class="toast-msg">${message}</div>
    </div>
    <button class="toast-close" aria-label="Dismiss">✕</button>
  `;

  const dismiss = () => {
    toast.classList.add('hiding');
    setTimeout(() => toast.remove(), 320);
  };

  toast.querySelector('.toast-close').addEventListener('click', dismiss);
  toastContainer.appendChild(toast);

  if (duration > 0) setTimeout(dismiss, duration);
  return toast;
}

/* ── Permission ──────────────────────────────────────────── */

async function requestNotificationPermission() {
  if (!('Notification' in window)) {
    console.warn('Notifications not supported');
    return 'denied';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';

  const result = await Notification.requestPermission();
  return result;
}

async function showNativeNotification(title, body, icon = './app-icon.jpg') {
  if (Notification.permission !== 'granted') return;
  // Chrome 86+ blocks new Notification() when a Service Worker is active.
  // Use registration.showNotification() instead when available.
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    try {
      const reg = await navigator.serviceWorker.getRegistration('./');
      if (reg) {
        reg.showNotification(title, { body, icon, badge: './app-icon.jpg', tag: title });
        return;
      }
    } catch (_) { /* fall through to legacy path */ }
  }
  const n = new Notification(title, { body, icon, badge: './app-icon.jpg', tag: title });
  n.onclick = () => { window.focus(); n.close(); };
}

/* ── Scheduler ──────────────────────────────────────────── */

/**
 * Schedule a reminder for a class.
 * @param {Object} reminder - from timetable parser
 */
function scheduleReminder(reminder) {
  const now = new Date();
  const target = new Date();
  // Manually compute reminder time to avoid setHours() with negative minutes,
  // which is undefined behaviour in older Safari (e.g. minute=0 → -5).
  let rH = reminder.hour, rM = reminder.minute - REMINDER_OFFSET_MINUTES;
  if (rM < 0) { rM += 60; rH -= 1; }
  target.setHours(rH, rM, 0, 0);

  const msUntil = target - now;
  if (msUntil < -60000) return; // already past + 1min grace

  const timerId = setTimeout(() => {
    const labTag = reminder.isLab ? '🧪 Lab' : '📚 Class';
    const title = `⏰ ${reminder.subject} in 10 min!`;
    const body  = `${labTag} @ ${reminder.room} — ${reminder.timeLabel}`;

    // Only show the in-app toast here.
    // The actual system push notification is handled server-side by the cron
    // (api/notify.js) via FCM → Service Worker, so we don't double-fire here.
    renderToast(title, body, reminder.isLab ? '🧪' : '📖', 8000);

    // Dispatch custom event for dashboard to highlight
    window.dispatchEvent(new CustomEvent('reminder-fired', { detail: reminder }));
  }, Math.max(0, msUntil));

  scheduledTimers.push({ id: reminder.id, timerId });
}

/**
 * Schedule all reminders for today from a timetable.
 * @param {Reminder[]} todayReminders
 */
function scheduleAll(todayReminders) {
  clearAllTimers();
  if (isVacationMode()) {
    console.log('[THWIP] Vacation mode active (through 15 Jan 2027) — reminders paused.');
    return;
  }
  for (const r of todayReminders) scheduleReminder(r);
  console.log(`[THWIP] Scheduled ${scheduledTimers.length} reminders for today.`);
}

function clearAllTimers() {
  scheduledTimers.forEach(t => clearTimeout(t.timerId));
  scheduledTimers = [];
}

/**
 * Get the next upcoming reminder from a list.
 * @param {Reminder[]} reminders
 * @returns {Reminder|null}
 */
function getNextReminder(reminders) {
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return reminders.find(r => r.hour * 60 + r.minute > nowMinutes) || null;
}

/**
 * Check if a reminder is in the past.
 */
function isPast(reminder) {
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return reminder.hour * 60 + reminder.minute + 55 < nowMinutes; // 55-min slot
}

/**
 * Check if a class is currently ongoing (started but not yet ended).
 */
function isOngoing(reminder) {
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const start = reminder.hour * 60 + reminder.minute;
  return nowMinutes >= start && nowMinutes < start + 55;
}

export {
  renderToast,
  initToasts,
  requestNotificationPermission,
  showNativeNotification,
  scheduleAll,
  clearAllTimers,
  getNextReminder,
  isPast,
  isOngoing,
  isVacationMode,
};


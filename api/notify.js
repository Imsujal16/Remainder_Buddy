/**
 * api/notify.js — Vercel Serverless Function
 *
 * Called every minute by cron-job.org.
 *
 * ── ARCHITECTURE: Section-based reads ────────────────────────────────────────
 *
 *  sections/{sectionId} → { section, timetable, tokens: { [fcm_token]: { chosenSubjects } } }
 *
 *  Reads per cron call = number of SECTIONS (~10-20), NOT number of users.
 *  At 2000 students across 20 sections:
 *    20 reads × 660 calls/day = 13,200 reads/day  ✅  (free Spark plan: 50K/day)
 *
 * ─── Environment variables ───────────────────────────────────────────────────
 *   FIREBASE_SERVICE_ACCOUNT   Full JSON string from serviceAccountKey.json
 *   CRON_SECRET                Random secret shared with cron-job.org header
 * ─────────────────────────────────────────────────────────────────────────────
 */

'use strict';

const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore, FieldValue }      = require('firebase-admin/firestore');
const { getMessaging }                  = require('firebase-admin/messaging');

function initAdmin() {
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT env var is missing');
    initializeApp({ credential: cert(JSON.parse(raw)) });
  }
  return { db: getFirestore(), messaging: getMessaging() };
}

const NOTIFY_BEFORE_MINUTES = 10;
const CLASS_HOUR_START      = 6;
const CLASS_HOUR_END        = 22;
const SECTIONS_COL          = 'sections';
const PWA_URL               = 'https://remainder-buddy.vercel.app';
const ICON_URL              = `${PWA_URL}/app-icon.jpg`;
const VACATION_START_MS     = Date.parse('2026-12-10T00:00:00+05:30');
const VACATION_END_MS       = Date.parse('2027-01-16T00:00:00+05:30'); // Exclusive -> active through 15 Jan 2027 IST

function isVacationMode(now = Date.now()) {
  return now >= VACATION_START_MS && now < VACATION_END_MS;
}

const FIRST_CLASS_LINES = [
  { title: 'RISE & THWIP! 🕷️',      body: (s,r) => `First mission of the day — ${s} 📍 ${r} in 10 min. Spider-senses: ACTIVATED!` },
  { title: 'WITH GREAT POWER... 🕸️', body: (s,r) => `...comes attendance! ${s} · 📍 ${r} starts in 10 min. Don't ghost it, hero!` },
  { title: '🦸 SUIT UP, HERO!',       body: (s,r) => `Day's first mission: ${s} · 📍 ${r} — 10 min to go!` },
  { title: 'GOOD MORNING, HERO! ☀️',  body: (s,r) => `${s} · 📍 ${r} in 10 min! Even Spider-Man shows up on time. Mostly.` },
  { title: 'THWIP THWIP! 🕸️',        body: (s,r) => `First class: ${s} · 📍 ${r} in 10 min. Your city needs you in the lecture hall!` },
];

/**
 * Returns the true IST wall-clock integers by reading formatToParts() directly.
 * DO NOT construct a new Date() from a locale string — JS parses it as local
 * time (UTC on Vercel), giving a result that is 5h30m off from IST.
 */
function getNowIST() {
  const now   = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour12:   false,
    year:     'numeric',
    month:    '2-digit',
    day:      '2-digit',
    hour:     '2-digit',
    minute:   '2-digit',
    weekday:  'short',
  }).formatToParts(now);

  const get = (type) => parts.find(p => p.type === type)?.value ?? '0';
  // hour12:false can emit "24" at midnight on some runtimes — clamp to 0.
  const h   = parseInt(get('hour'), 10) % 24;
  const m   = parseInt(get('minute'), 10);
  // Some V8/Node builds emit "Sun." (with trailing period) — strip it to be safe.
  const WEEKDAY_MAP = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = get('weekday').replace(/\./g, '').trim();
  const day = WEEKDAY_MAP[weekday] ?? -1;
  const timeStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} IST`;
  return { h, m, day, timeStr };
}

function getNotifTime(classHour, classMinute) {
  let m = classMinute - NOTIFY_BEFORE_MINUTES, h = classHour;
  if (m < 0) { m += 60; h -= 1; }
  if (h < 0)   h += 24;
  return { notifHour: h, notifMinute: m };
}

function getFirstClassToday(timetable, dayOfWeek) {
  return timetable
    .filter(r => r.day === dayOfWeek)
    .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute))[0] || null;
}

function passesFilter(reminder, chosenSubjects) {
  if (!Array.isArray(chosenSubjects) || !chosenSubjects.length) return true;
  // Use >= 1 (not > 1) so single-option elective groups aren't silently dropped.
  if (Array.isArray(reminder.choices) && reminder.choices.length >= 1) {
    return reminder.choices.some(c => chosenSubjects.includes(c));
  }
  return chosenSubjects.includes(reminder.subject);
}

function resolveSubject(reminder, chosenSubjects) {
  if (Array.isArray(reminder.choices) && reminder.choices.length > 1 && Array.isArray(chosenSubjects)) {
    const picked = reminder.choices.find(c => chosenSubjects.includes(c));
    if (picked) return picked;
  }
  return reminder.subject;
}

function buildFirstClassMessage(token, r) {
  const room = r.room || 'TBA';
  const lab  = r.isLab ? '🧪 LAB · ' : '';
  const line = FIRST_CLASS_LINES[r.day % FIRST_CLASS_LINES.length];
  const body = `${lab}${line.body(r.subject, room)}`;
  return {
    token,
    webpush: {
      notification: {
        title: line.title, body, icon: ICON_URL, badge: ICON_URL,
        tag: `thwip-first-${r.day}-${r.hour}-${r.minute}`,
      },
      fcmOptions: { link: PWA_URL },
    },
    data: { subject: String(r.subject || ''), room: String(r.room || ''), rawCell: String(r.rawCell || ''), timeLabel: String(r.timeLabel || ''), url: PWA_URL, type: 'first_class_reminder' },
  };
}

function buildMessage(token, r) {
  const display = r.rawCell || r.subject || 'Class';
  const room    = r.room    || 'TBA';
  const lab     = r.isLab  ? '🧪 LAB · ' : '';
  return {
    token,
    webpush: {
      notification: {
        title: 'THWIP! 🕷️', body: `${lab}${display} starts in 10 min 📍 ${room}`,
        icon: ICON_URL, badge: ICON_URL,
        tag: `thwip-${r.day}-${r.hour}-${r.minute}`,
      },
      fcmOptions: { link: PWA_URL },
    },
    data: { subject: String(r.subject || ''), room: String(r.room || ''), rawCell: String(r.rawCell || ''), timeLabel: String(r.timeLabel || ''), url: PWA_URL, type: 'class_reminder' },
  };
}

module.exports = async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const provided = req.headers['x-cron-secret'] ||
                     req.query.secret ||
                     (req.headers.authorization && req.headers.authorization.replace(/^Bearer\s+/i, ''));
    if (provided && provided !== cronSecret) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
  }

  const { h, m, day, timeStr } = getNowIST();

  if (isVacationMode()) return res.json({ ok: true, skipped: true, reason: 'Vacation break (through 15 Jan 2027)', time: timeStr });
  if (day === 0 || day === 6) return res.json({ ok: true, skipped: true, reason: 'Weekend', time: timeStr });
  if (h < CLASS_HOUR_START || h >= CLASS_HOUR_END) return res.json({ ok: true, skipped: true, reason: 'Outside class hours', time: timeStr });

  let db, messaging;
  try {
    ({ db, messaging } = initAdmin());
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }

  /* ── Fetch all SECTION docs — O(sections) not O(users) ── */
  let snapshot;
  try {
    snapshot = await db.collection(SECTIONS_COL).get();
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }

  if (snapshot.empty) return res.json({ ok: true, sent: 0, time: timeStr, message: 'No sections in Firestore yet' });

  const sendJobs    = [];
  const staleTokens = [];

  for (const sectionDoc of snapshot.docs) {
    const { timetable, tokens } = sectionDoc.data();
    if (!Array.isArray(timetable) || !timetable.length) continue;
    if (!tokens || typeof tokens !== 'object')          continue;

    const firstClass = getFirstClassToday(timetable, day);

    // Deduplicate timetable entries (multiple uploads can create duplicates)
    const seen = new Set();
    const dedupedTimetable = timetable.filter(r => {
      const key = `${r.day}-${r.hour}-${r.minute}-${r.subject}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    for (const [token, tokenData] of Object.entries(tokens)) {
      if (!token) continue;
      const chosenSubjects = tokenData?.chosenSubjects || [];

      // Collect ALL reminders for this time slot that pass the filter
      const matchingReminders = [];

      // First pass: match ONLY the exact current minute
      for (const reminder of dedupedTimetable) {
        if (reminder.day !== day) continue;
        const { notifHour, notifMinute } = getNotifTime(reminder.hour, reminder.minute);
        if (notifHour !== h || notifMinute !== m) continue;
        if (passesFilter(reminder, chosenSubjects)) {
          matchingReminders.push(reminder);
        }
      }

      // Second pass (cold-start fallback): if NOTHING matched this exact minute,
      // also check the previous minute. Vercel cold-starts (200-800ms) can push
      // the execution into the next minute after rollover, causing missed reminders.
      // The FCM message `tag` is unique per class slot so the device deduplicates
      // if the same notification is sent twice in consecutive minutes.
      if (matchingReminders.length === 0) {
        const prevM = m === 0 ? 59 : m - 1;
        const prevH = m === 0 ? (h === 0 ? 23 : h - 1) : h;
        for (const reminder of dedupedTimetable) {
          if (reminder.day !== day) continue;
          const { notifHour, notifMinute } = getNotifTime(reminder.hour, reminder.minute);
          if (notifHour !== prevH || notifMinute !== prevM) continue;
          if (passesFilter(reminder, chosenSubjects)) {
            matchingReminders.push(reminder);
          }
        }
      }

      if (matchingReminders.length === 0) continue;

      // Prioritize: pick the reminder whose subject is explicitly in chosenSubjects.
      // If none match exactly (e.g. chosenSubjects is empty = all allowed), take first.
      const reminder = matchingReminders.find(r =>
        chosenSubjects.length === 0 || chosenSubjects.includes(resolveSubject(r, chosenSubjects))
      ) || matchingReminders[0];

      const subject = resolveSubject(reminder, chosenSubjects);
      const isFirst = firstClass && firstClass.hour === reminder.hour && firstClass.minute === reminder.minute;
      const message = isFirst
        ? buildFirstClassMessage(token, { ...reminder, subject })
        : buildMessage(token, { ...reminder, subject });

      sendJobs.push({ token, message, sectionRef: sectionDoc.ref, isFirst, subject, reminder });
    }
  }

  if (sendJobs.length === 0) return res.json({ ok: true, sent: 0, time: timeStr, message: 'No classes due now' });

  const results = await Promise.allSettled(
    sendJobs.map(async ({ token, message, sectionRef, isFirst, subject, reminder }) => {
      try {
        await messaging.send(message);
        console.log(`[THWIP] ✅ ${isFirst ? '🌅 FIRST' : '📚'} ${subject} @ ${reminder.timeLabel} → ${token.slice(0,12)}…`);
        return { success: true };
      } catch (err) {
        console.error(`[THWIP] ❌ ${token.slice(0,12)}… :`, err.code);
        if (
          err.code === 'messaging/registration-token-not-registered' ||
          err.code === 'messaging/invalid-registration-token'
        ) {
          staleTokens.push({ sectionRef, token });
        }
        return { success: false, error: err.code };
      }
    })
  );

  if (staleTokens.length > 0) {
    try {
      const batch = db.batch();
      staleTokens.forEach(({ sectionRef, token }) => {
        batch.update(sectionRef, { [`tokens.${token}`]: FieldValue.delete() });
      });
      await batch.commit();
      console.log(`[THWIP] 🗑️ Purged ${staleTokens.length} stale token(s)`);
    } catch (e) {
      console.warn('[THWIP] Token purge failed:', e.message);
    }
  }

  return res.json({
    ok: true,
    sent:            results.filter(r => r.value?.success).length,
    failed:          results.filter(r => !r.value?.success).length,
    staleRemoved:    staleTokens.length,
    sectionsChecked: snapshot.size,
    time:            timeStr,
  });
};

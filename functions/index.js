/**
 * functions/index.js — Web Slinger Reminders · Firebase Cloud Functions
 *
 * Exports:
 *   sendClassReminders  — Pub/Sub scheduled function (every 1 minute, IST)
 *
 * Firestore data contract (set by the frontend):
 *   Collection : schedules
 *   Document ID: {FCM device token}
 *   Fields:
 *     token       {string}   FCM registration token
 *     section     {string}   e.g. '24-CSE III'
 *     timetable   {Array}    Array of Reminder objects (see schema below)
 *     lastUpdated {Timestamp}
 *
 * Reminder object schema (produced by src/xlsx-parser.js):
 *   day       {number}  JS day-of-week  (1=Mon … 5=Fri, matches Date.getDay())
 *   hour      {number}  Class start hour   in IST (0–23)
 *   minute    {number}  Class start minute in IST (0–59)
 *   subject   {string}  Short label (first segment before '/')
 *   rawCell   {string}  Full cell text, may contain '/' separated parallel classes
 *   room      {string}  Room code e.g. 'NB 311'
 *   isLab     {boolean} true if a LAB session
 *   timeLabel {string}  Human-readable e.g. '9:00 AM'
 *   section   {string}  Section name
 *
 * Notification is fired exactly NOTIFY_BEFORE_MINUTES before the class,
 * using webpush overrides for branded PWA experience on mobile.
 *
 * No extra npm packages required:
 *   - IST time derived via native Intl (no moment-timezone needed)
 *   - All other logic uses standard Node.js built-ins
 */

'use strict';

const { onSchedule }    = require('firebase-functions/v2/scheduler');
const { setGlobalOptions } = require('firebase-functions');
const logger            = require('firebase-functions/logger');
const admin             = require('firebase-admin');

/* ── Initialise admin singleton ── */
admin.initializeApp();
const db        = admin.firestore();
const messaging = admin.messaging();

/* ── Tuning constants ── */

/** How many minutes before class the notification fires. */
const NOTIFY_BEFORE_MINUTES = 10;

/**
 * Hour window during which the scheduler performs Firestore reads.
 * Outside these hours every invocation exits immediately — saves reads + cost.
 * 07:00–18:59 IST covers the full college timetable plus a safety margin.
 */
const CLASS_HOUR_START = 7;
const CLASS_HOUR_END   = 19; // exclusive

/** Firestore collection that the frontend writes to. */
const SCHEDULES_COLLECTION = 'schedules';

/**
 * Public URL of the hosted PWA.
 * Used as the notification icon URL and the click-through destination.
 * ⚠️  Update this once you have a stable hosting URL (GitHub Pages / Firebase Hosting).
 */
const PWA_URL   = 'https://imsujal16.github.io/Remainder_Buddy';
const ICON_URL  = `${PWA_URL}/crouch.png`;

/* ── Global Cloud Functions options ── */
setGlobalOptions({
  maxInstances: 3,            // No need for more — runs once per minute
  region: 'asia-south1',     // Mumbai — closest to target users
});

/* ════════════════════════════════════════════════════════════════════════════
   HELPER: Get current date/time in IST without any external library
   Uses the native Intl trick: parse the locale string back to a Date so that
   .getHours(), .getMinutes(), .getDay() all return IST values.
   ════════════════════════════════════════════════════════════════════════════ */
function getNowIST() {
  // 'en-CA' gives a locale string in YYYY-MM-DD, HH:MM:SS format — easy to parse
  const istLocale = new Date().toLocaleString('en-CA', {
    timeZone: 'Asia/Kolkata',
    hour12: false,
    year:    'numeric',
    month:   '2-digit',
    day:     '2-digit',
    hour:    '2-digit',
    minute:  '2-digit',
    second:  '2-digit',
  });
  // istLocale → "2026-08-06, 14:32:07"
  // Strip comma and reconstruct a parseable string
  const clean = istLocale.replace(',', '');
  return new Date(clean);
}

/* ════════════════════════════════════════════════════════════════════════════
   HELPER: Compute the notification-fire time from a class start time.
   Returns { notifHour, notifMinute } after subtracting NOTIFY_BEFORE_MINUTES.
   Handles midnight rollover (edge case: class at 00:05 → notify at 23:55).
   ════════════════════════════════════════════════════════════════════════════ */
function getNotifTime(classHour, classMinute) {
  let notifMinute = classMinute - NOTIFY_BEFORE_MINUTES;
  let notifHour   = classHour;

  if (notifMinute < 0) {
    notifMinute += 60;
    notifHour   -= 1;
  }
  if (notifHour < 0) notifHour += 24;

  return { notifHour, notifMinute };
}

/* ════════════════════════════════════════════════════════════════════════════
   HELPER: Build the FCM message object for a single class reminder.
   Uses webpush overrides so the browser SW gets branded content.
   ════════════════════════════════════════════════════════════════════════════ */
function buildFCMMessage(token, reminder) {
  // Full cell text (may include parallel classes like "ADS /CE&DHA /BDA")
  const displayText = reminder.rawCell || reminder.subject || 'Class';
  const room        = reminder.room    || 'TBA';
  const labBadge    = reminder.isLab   ? '🧪 LAB · ' : '';

  const notifTitle  = 'THWIP! 🕷️';
  const notifBody   = `${labBadge}${displayText}\n📍 ${room}`;
  const shortBody   = `${labBadge}${reminder.subject || displayText} · ${room}`;

  return {
    token,

    /* ── Notification block ── used by FCM if no platform override matches */
    notification: {
      title:    notifTitle,
      body:     shortBody,
      imageUrl: ICON_URL,
    },

    /* ── Web Push (PWA on browser/Android Chrome) ── */
    webpush: {
      notification: {
        title:              notifTitle,
        body:               notifBody,    // Full text with room
        icon:               ICON_URL,
        badge:              ICON_URL,     // Monochrome icon in Android status bar
        requireInteraction: true,         // Stays until dismissed
        vibrate:            [200, 100, 200, 100, 200],
        tag:                `thwip-${reminder.day}-${reminder.hour}-${reminder.minute}`,
        timestamp:          Date.now(),
        actions: [
          { action: 'open',    title: '📅 Open App' },
          { action: 'dismiss', title: '✕ Later'     },
        ],
      },
      fcmOptions: {
        link: PWA_URL,   // Tapping notification opens / focuses the PWA
      },
    },

    /* ── Android native app (future-proofing) ── */
    android: {
      priority: 'high',
      notification: {
        color:         '#E8392A',  // Web Slinger red
        clickAction:   'OPEN_PWA',
        channelId:     'class_reminders',
      },
    },

    /* ── Arbitrary data payload readable by the SW / app ── */
    data: {
      type:      'class_reminder',
      subject:   String(reminder.subject  || ''),
      room:      String(reminder.room     || ''),
      rawCell:   String(reminder.rawCell  || reminder.subject || ''),
      timeLabel: String(reminder.timeLabel || ''),
      section:   String(reminder.section  || ''),
      url:       PWA_URL,
    },
  };
}

/* ════════════════════════════════════════════════════════════════════════════
   MAIN EXPORT: sendClassReminders
   Pub/Sub scheduled function — fires every minute in the IST timezone.
   Cloud Scheduler guarantees the cron runs in the specified timeZone so the
   '* * * * *' cadence is already IST-aware at the scheduler level, but we
   double-check with getNowIST() for the exact hour/minute comparison.
   ════════════════════════════════════════════════════════════════════════════ */
exports.sendClassReminders = onSchedule(
  {
    schedule:    '* * * * *',       // Every minute
    timeZone:    'Asia/Kolkata',    // Cloud Scheduler runs in IST context
    region:      'asia-south1',     // Mumbai DC — low latency for India
    memory:      '256MiB',
    timeoutSeconds: 55,             // Must finish before next invocation (60s)
    maxInstances:   1,              // Never allow concurrent runs — prevents double-sends
  },

  async (event) => {
    /* ── 1. Establish current IST time ── */
    const nowIST         = getNowIST();
    const currentHour    = nowIST.getHours();
    const currentMinute  = nowIST.getMinutes();
    const todayDayOfWeek = nowIST.getDay();   // 0=Sun … 6=Sat

    const timeStamp = `${String(currentHour).padStart(2,'0')}:${String(currentMinute).padStart(2,'0')} IST`;

    logger.info(`[THWIP] Tick at ${timeStamp} · Day ${todayDayOfWeek}`);

    /* ── 2. Early exit outside class hours (saves Firestore reads) ── */
    if (currentHour < CLASS_HOUR_START || currentHour >= CLASS_HOUR_END) {
      logger.info(`[THWIP] Outside class hours (${timeStamp}). Skipping Firestore read.`);
      return;
    }

    /* ── 3. Fetch all user schedules from Firestore ── */
    let snapshot;
    try {
      snapshot = await db.collection(SCHEDULES_COLLECTION).get();
    } catch (err) {
      logger.error('[THWIP] Firestore read failed:', err);
      return;
    }

    if (snapshot.empty) {
      logger.info('[THWIP] No schedules in Firestore. Nothing to do.');
      return;
    }

    logger.info(`[THWIP] ${snapshot.size} user schedule(s) loaded. Checking for ${NOTIFY_BEFORE_MINUTES}-min alerts…`);

    /* ── 4. Iterate users, find classes due for notification this minute ── */
    const sendJobs     = [];  // { token, message, classLabel }
    const invalidTokens = new Set();

    for (const docSnap of snapshot.docs) {
      const data = docSnap.data();
      const { token, timetable } = data;

      if (!token || !Array.isArray(timetable) || timetable.length === 0) {
        logger.warn(`[THWIP] Document ${docSnap.id} missing token or timetable. Skipping.`);
        continue;
      }

      for (const reminder of timetable) {
        /* Only consider classes on today's day of the week */
        if (reminder.day !== todayDayOfWeek) continue;

        /* Compute when this class's notification should fire */
        const { notifHour, notifMinute } = getNotifTime(reminder.hour, reminder.minute);

        /* Is this the exact minute we should fire? */
        if (notifHour !== currentHour || notifMinute !== currentMinute) continue;

        /* ✅ Match! Queue this notification */
        const classLabel = `${reminder.rawCell || reminder.subject} @ ${reminder.timeLabel}`;
        logger.info(`[THWIP] Queuing: ${token.slice(0, 15)}… → ${classLabel}`);

        sendJobs.push({
          token,
          message:    buildFCMMessage(token, reminder),
          classLabel,
        });
      }
    }

    if (sendJobs.length === 0) {
      logger.info(`[THWIP] No classes due for notification at ${timeStamp}.`);
      return;
    }

    logger.info(`[THWIP] Firing ${sendJobs.length} notification(s)…`);

    /* ── 5. Send all notifications in parallel ── */
    const results = await Promise.allSettled(
      sendJobs.map(async (job) => {
        try {
          const messageId = await messaging.send(job.message);
          logger.info(`[THWIP] ✅ Sent  ${job.token.slice(0, 15)}… → ${job.classLabel} (${messageId})`);
          return { success: true, token: job.token };
        } catch (err) {
          logger.error(`[THWIP] ❌ Failed ${job.token.slice(0, 15)}… → ${job.classLabel}`, {
            code:    err.code,
            message: err.message,
          });

          /* Collect tokens that are no longer registered (user uninstalled/cleared app) */
          if (
            err.code === 'messaging/registration-token-not-registered' ||
            err.code === 'messaging/invalid-registration-token'        ||
            err.code === 'messaging/invalid-argument'
          ) {
            invalidTokens.add(job.token);
          }

          return { success: false, token: job.token, error: err.code };
        }
      })
    );

    /* ── 6. Summarise results ── */
    const sent   = results.filter(r => r.status === 'fulfilled' && r.value?.success).length;
    const failed = results.filter(r => r.status === 'fulfilled' && !r.value?.success).length;
    logger.info(`[THWIP] Results — ${sent} sent · ${failed} failed · ${invalidTokens.size} stale tokens`);

    /* ── 7. Clean up invalid/stale FCM tokens from Firestore ── */
    if (invalidTokens.size > 0) {
      logger.info(`[THWIP] Purging ${invalidTokens.size} stale token(s) from Firestore…`);
      try {
        const batch = db.batch();
        for (const staleToken of invalidTokens) {
          batch.delete(db.collection(SCHEDULES_COLLECTION).doc(staleToken));
        }
        await batch.commit();
        logger.info(`[THWIP] Purge complete.`);
      } catch (cleanupErr) {
        // Non-fatal — stale tokens just won't receive notifications anyway
        logger.warn('[THWIP] Stale token purge failed (non-fatal):', cleanupErr.message);
      }
    }
  }
);

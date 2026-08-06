/**
 * api/notify.js — Vercel Serverless Function
 *
 * Called every minute by cron-job.org (free, no credit card).
 * Checks Firestore → finds classes starting in 10 min → sends FCM push.
 *
 * ─── Environment variables (set in Vercel Dashboard → Settings → Env Vars) ───
 *   FIREBASE_SERVICE_ACCOUNT   Full JSON string from serviceAccountKey.json
 *   CRON_SECRET                Random secret shared with cron-job.org header
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * No extra npm packages needed — firebase-admin is already in root package.json
 */

'use strict';

const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore }                  = require('firebase-admin/firestore');
const { getMessaging }                  = require('firebase-admin/messaging');

/* ── Safe Singleton Firebase init helper ── */
function initAdmin() {
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT environment variable is missing in Vercel settings');
    }
    const serviceAccount = JSON.parse(raw);
    initializeApp({ credential: cert(serviceAccount) });
  }
  return { db: getFirestore(), messaging: getMessaging() };
}

/* ── Constants ── */
const NOTIFY_BEFORE_MINUTES = 10;
const CLASS_HOUR_START      = 8;   // First reminder can fire from 8:50 AM IST (for 9:00 AM class)
const CLASS_HOUR_END        = 18;  // No reminders checked after 6:00 PM IST (classes end by 6 PM)
const PWA_URL   = 'https://remainder-buddy.vercel.app'; // ← your Vercel URL
const ICON_URL  = `${PWA_URL}/crouch.png`;

/* ── Get current date/time in IST without any library ── */
function getNowIST() {
  const s = new Date().toLocaleString('en-CA', {
    timeZone: 'Asia/Kolkata',
    hour12:   false,
    year:     'numeric',
    month:    '2-digit',
    day:      '2-digit',
    hour:     '2-digit',
    minute:   '2-digit',
    second:   '2-digit',
  });
  // 'en-CA' → "2026-08-06, 14:32:07" — strip comma and parse
  return new Date(s.replace(',', ''));
}

/* ── Compute notification fire time (classTime − 10 min) ── */
function getNotifTime(classHour, classMinute) {
  let notifMinute = classMinute - NOTIFY_BEFORE_MINUTES;
  let notifHour   = classHour;
  if (notifMinute < 0) { notifMinute += 60; notifHour -= 1; }
  if (notifHour   < 0)   notifHour   += 24;
  return { notifHour, notifMinute };
}

/* ── Build FCM message for a single class reminder ── */
function buildMessage(token, reminder) {
  const display = reminder.rawCell || reminder.subject || 'Class';
  const room    = reminder.room    || 'TBA';
  const lab     = reminder.isLab  ? '🧪 LAB · ' : '';

  return {
    token,
    notification: {
      title: 'THWIP! 🕷️',
      body:  `${lab}${reminder.subject || display} · Room ${room}`,
    },
    /* Webpush override — Android / Chrome / Edge */
    webpush: {
      notification: {
        title:              'THWIP! 🕷️',
        body:               `${lab}${display}\n📍 ${room}`,
        icon:               ICON_URL,
        badge:              ICON_URL,
        requireInteraction: true,
        vibrate:            [200, 100, 200, 100, 200],
        tag:                `thwip-${reminder.day}-${reminder.hour}-${reminder.minute}`,
        timestamp:          Date.now(),
        actions: [
          { action: 'open',    title: '📅 Open App' },
          { action: 'dismiss', title: '✕ Later'     },
        ],
      },
      fcmOptions: { link: PWA_URL },
    },
    /* APNs override — iOS Safari PWA (best-effort, Apple restricts killed apps) */
    apns: {
      payload: {
        aps: {
          alert: {
            title: 'THWIP! 🕷️',
            body:  `${lab}${display} · 📍 ${room}`,
          },
          sound: 'default',
          badge: 1,
          'content-available': 1,
        },
      },
      fcmOptions: { link: PWA_URL },
    },
    /* Data payload readable by the service worker */
    data: {
      subject:   String(reminder.subject   || ''),
      room:      String(reminder.room      || ''),
      rawCell:   String(reminder.rawCell   || ''),
      timeLabel: String(reminder.timeLabel || ''),
      url:       PWA_URL,
      type:      'class_reminder',
    },
  };
}


/* ════════════════════════════════════════════════════════════════════════════
   MAIN HANDLER — called by Vercel on every HTTP request from cron-job.org
   ════════════════════════════════════════════════════════════════════════════ */
module.exports = async (req, res) => {
  /* ── Only allow GET and POST ── */
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  /* ── Initialize Firebase Admin safely ── */
  let db, messaging;
  try {
    const admin = initAdmin();
    db = admin.db;
    messaging = admin.messaging;
  } catch (err) {
    console.error('[THWIP] Init error:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }

  /* ── Security: verify secret token set in Vercel + cron-job.org ──
     cron-job.org sends this as a custom request header.
     Prevents random people from hitting your endpoint and wasting quota.  */
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const provided = req.headers['x-cron-secret'] || req.query.secret;
    if (provided !== cronSecret) {
      console.warn('[THWIP] Unauthorized request blocked');
      return res.status(401).json({ error: 'Unauthorized' });
    }
  }

  /* ── IST time ── */
  const nowIST         = getNowIST();
  const currentHour    = nowIST.getHours();
  const currentMinute  = nowIST.getMinutes();
  const todayDayOfWeek = nowIST.getDay(); // 0=Sun 1=Mon … 6=Sat
  const timeStr = `${String(currentHour).padStart(2,'0')}:${String(currentMinute).padStart(2,'0')} IST`;

  /* ── Skip outside class hours (saves Firestore reads) ── */
  if (currentHour < CLASS_HOUR_START || currentHour >= CLASS_HOUR_END) {
    return res.json({ ok: true, skipped: true, reason: 'Outside class hours', time: timeStr });
  }

  /* ── Fetch all user schedules from Firestore ── */
  let snapshot;
  try {
    snapshot = await db.collection('schedules').get();
  } catch (err) {
    console.error('[THWIP] Firestore error:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }

  if (snapshot.empty) {
    return res.json({ ok: true, sent: 0, time: timeStr, message: 'No schedules in Firestore' });
  }

  /* ── Find all classes due for notification this minute ── */
  const sendJobs   = [];
  const staleTokens = new Set();

  for (const docSnap of snapshot.docs) {
    const { token, timetable } = docSnap.data();
    if (!token || !Array.isArray(timetable) || !timetable.length) continue;

    for (const reminder of timetable) {
      if (reminder.day !== todayDayOfWeek) continue;

      const { notifHour, notifMinute } = getNotifTime(reminder.hour, reminder.minute);
      if (notifHour !== currentHour || notifMinute !== currentMinute) continue;

      // ✅ Match — this class fires in exactly NOTIFY_BEFORE_MINUTES
      sendJobs.push({ token, message: buildMessage(token, reminder), reminder });
    }
  }

  /* ── Nothing to send this minute ── */
  if (sendJobs.length === 0) {
    return res.json({ ok: true, sent: 0, time: timeStr, message: 'No classes due now' });
  }

  /* ── Fire all notifications in parallel ── */
  const results = await Promise.allSettled(
    sendJobs.map(async ({ token, message, reminder }) => {
      try {
        await messaging.send(message);
        console.log(`[THWIP] ✅ Sent to ${token.slice(0,15)}… → ${reminder.subject} @ ${reminder.timeLabel}`);
        return { success: true, token };
      } catch (err) {
        console.error(`[THWIP] ❌ Failed ${token.slice(0,15)}…:`, err.code);
        if (
          err.code === 'messaging/registration-token-not-registered' ||
          err.code === 'messaging/invalid-registration-token'
        ) {
          staleTokens.add(token);
        }
        return { success: false, token, error: err.code };
      }
    })
  );

  /* ── Auto-purge stale/unregistered FCM tokens from Firestore ── */
  if (staleTokens.size > 0) {
    try {
      const batch = db.batch();
      for (const t of staleTokens) batch.delete(db.collection('schedules').doc(t));
      await batch.commit();
      console.log(`[THWIP] 🗑️ Purged ${staleTokens.size} stale token(s)`);
    } catch (e) {
      console.warn('[THWIP] Token purge failed (non-fatal):', e.message);
    }
  }

  const sent   = results.filter(r => r.value?.success).length;
  const failed = results.filter(r => !r.value?.success).length;

  return res.json({
    ok:           true,
    sent,
    failed,
    staleRemoved: staleTokens.size,
    time:         timeStr,
    checked:      snapshot.size,
  });
};

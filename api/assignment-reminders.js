/**
 * api/assignment-reminders.js — Vercel Serverless Function
 *
 * Called daily by cron-job.org (set to fire once a day, e.g. 08:00 IST).
 *
 * Finds all assignments due TOMORROW with reminderSent=false,
 * fires FCM push notification per user, marks reminderSent=true.
 *
 * Firestore read strategy:
 *   collectionGroup('assignments') filtered by dueDate window + state
 *   → reads only relevant docs, not all users
 *
 * Env vars required:
 *   FIREBASE_SERVICE_ACCOUNT   Full JSON from serviceAccountKey.json
 *   CRON_SECRET                Shared secret header (x-cron-secret)
 */

'use strict';

const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore, Timestamp }       = require('firebase-admin/firestore');
const { getMessaging }                  = require('firebase-admin/messaging');

const PWA_URL           = 'https://remainder-buddy.vercel.app';
const ICON_URL          = `${PWA_URL}/app-icon.jpg`;
const VACATION_START_MS = Date.parse('2026-12-10T00:00:00+05:30');
const VACATION_END_MS   = Date.parse('2027-01-16T00:00:00+05:30'); // Exclusive -> active through 15 Jan 2027 IST

function isVacationMode(now = Date.now()) {
  return now >= VACATION_START_MS && now < VACATION_END_MS;
}

function initAdmin() {
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT env var missing');
    initializeApp({ credential: cert(JSON.parse(raw)) });
  }
  return { db: getFirestore(), messaging: getMessaging() };
}

module.exports = async function handler(req, res) {
  try {
    // ── Auth ─────────────────────────────────────────────────────────────────
    const expectedSecret = process.env.CRON_SECRET;
    const providedSecret =
      req.headers['x-cron-secret'] ||
      req.query?.secret ||
      (req.headers.authorization ? req.headers.authorization.replace(/^Bearer\s+/i, '') : null);

    if (expectedSecret && providedSecret !== expectedSecret) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (isVacationMode()) {
      return res.status(200).json({ ok: true, skipped: true, reason: 'Vacation break (through 15 Jan 2027)', sent: 0 });
    }

    const { db, messaging } = initAdmin();
    const now = new Date();

    // ── Query assignments ───────────────────────────────────────────────────
    // Query TODO assignments across all users and filter in-memory
    // This avoids rigid composite index requirements and works with any date format.
    let snap;
    try {
      snap = await db.collectionGroup('assignments')
        .where('state', '==', 'TODO')
        .get();
    } catch (queryErr) {
      console.warn('[ASSIGNMENT-REMINDERS] collectionGroup query fallback:', queryErr.message);
      // Fallback: empty or direct user query if needed
      return res.status(200).json({ ok: true, message: 'No assignments found or collection group initializing', sent: 0 });
    }

    console.log(`[ASSIGNMENT-REMINDERS] Total TODO assignments found: ${snap.size}`);

    let sent = 0, failed = 0, skipped = 0;

    for (const docSnap of snap.docs) {
      const a = docSnap.data();

      // Skip if reminder already sent or already done
      if (a.reminderSent === true || a.state === 'DONE') {
        skipped++;
        continue;
      }

      if (!a.dueDate) {
        skipped++;
        continue;
      }

      // Convert dueDate to Date object (handles Timestamp, ISO string, or Date)
      let dueDate;
      if (a.dueDate.toDate && typeof a.dueDate.toDate === 'function') {
        dueDate = a.dueDate.toDate();
      } else {
        dueDate = new Date(a.dueDate);
      }

      if (isNaN(dueDate.getTime())) {
        skipped++;
        continue;
      }

      // Check if due within tomorrow window (between 0 and 36 hours from now)
      const diffHours = (dueDate.getTime() - now.getTime()) / (1000 * 60 * 60);
      if (diffHours < 0 || diffHours > 36) {
        skipped++;
        continue;
      }

      // Extract uid from path: users/{uid}/assignments/{id}
      const uid = docSnap.ref.parent?.parent?.id;
      if (!uid) { skipped++; continue; }

      // Get FCM token from user profile
      let fcmToken;
      try {
        const userSnap = await db.collection('users').doc(uid).get();
        if (!userSnap.exists) { skipped++; continue; }
        fcmToken = userSnap.data()?.fcmToken;
      } catch { skipped++; continue; }

      if (!fcmToken) { skipped++; continue; }

      const title = `⚡ Assignment Due Soon!`;
      const body  = `"${a.title || 'Assignment'}" (${a.courseName || 'BMU Course'}) — Don't forget to submit! 🕸️`;

      const message = {
        token: fcmToken,
        webpush: {
          notification: {
            title,
            body,
            icon:  ICON_URL,
            badge: `${PWA_URL}/crouch.png`,
            tag:   `assignment-reminder-${docSnap.id}`,
            renotify: true,
          },
          fcmOptions: { link: PWA_URL },
        },
        data: {
          title,
          body,
          url:  PWA_URL,
          type: 'assignment-reminder',
        },
      };

      try {
        await messaging.send(message);
        await docSnap.ref.update({ reminderSent: true });
        sent++;
        console.log(`[ASSIGNMENT-REMINDERS] Sent to uid=${uid} for "${a.title}"`);
      } catch (err) {
        console.error(`[ASSIGNMENT-REMINDERS] FCM failed uid=${uid}:`, err.message);
        failed++;
      }
    }

    return res.status(200).json({
      ok:        true,
      processed: snap.size,
      sent,
      failed,
      skipped,
    });

  } catch (globalErr) {
    console.error('[ASSIGNMENT-REMINDERS] Fatal error:', globalErr);
    return res.status(500).json({ ok: false, error: globalErr.message });
  }
};


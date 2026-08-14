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

const PWA_URL  = 'https://remainder-buddy.vercel.app';
const ICON_URL = `${PWA_URL}/app-icon.jpg`;

function initAdmin() {
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT env var missing');
    initializeApp({ credential: cert(JSON.parse(raw)) });
  }
  return { db: getFirestore(), messaging: getMessaging() };
}

module.exports = async function handler(req, res) {
  // ── Auth ─────────────────────────────────────────────────────────────────
  const secret = req.headers['x-cron-secret'];
  if (secret !== process.env.CRON_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { db, messaging } = initAdmin();

  // ── Tomorrow window (IST offset handled by cron timing) ─────────────────
  const now       = new Date();
  const tomorrow  = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const startTs = Timestamp.fromDate(new Date(
    tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 0, 0, 0
  ));
  const endTs = Timestamp.fromDate(new Date(
    tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 23, 59, 59
  ));

  // ── Query all users' assignments due tomorrow ─────────────────────────────
  let snap;
  try {
    snap = await db.collectionGroup('assignments')
      .where('dueDate',      '>=', startTs)
      .where('dueDate',      '<=', endTs)
      .where('reminderSent', '==', false)
      .where('state',        '==', 'TODO')
      .get();
  } catch (e) {
    console.error('[ASSIGNMENT-REMINDERS] Query error:', e.message);
    // collectionGroup index may not be created yet
    return res.status(500).json({ error: e.message });
  }

  console.log(`[ASSIGNMENT-REMINDERS] Found ${snap.size} assignments due tomorrow.`);

  let sent = 0, failed = 0, skipped = 0;

  for (const docSnap of snap.docs) {
    const a = docSnap.data();

    // Extract uid from path: users/{uid}/assignments/{id}
    const uid = docSnap.ref.parent?.parent?.id;
    if (!uid) { skipped++; continue; }

    // Get FCM token from user profile
    let fcmToken;
    try {
      const userSnap = await db.collection('users').doc(uid).get();
      if (!userSnap.exists) { skipped++; continue; }
      fcmToken = userSnap.data().fcmToken;
    } catch { skipped++; continue; }

    if (!fcmToken) { skipped++; continue; }

    const title = `⚡ Assignment Due Tomorrow!`;
    const body  = `"${a.title}" in ${a.courseName} — Don't forget to submit! 🕸️`;

    const message = {
      token:   fcmToken,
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
};

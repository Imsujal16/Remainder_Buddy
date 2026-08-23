/**
 * api/notify-post.js â€” Vercel Serverless Function
 *
 * Called by the client immediately after a community post is created.
 *
 * POST /api/notify-post
 * Body: { title, heroAlias, tag, postId, posterToken }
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

const SECTIONS_COL   = 'sections';
const COOLDOWNS_COL  = 'post_cooldowns';  // post_cooldowns/{uid} â†’ { lastNotifAt }
const COOLDOWN_MS    = 5 * 60 * 1000;    // 5 minutes in ms
const PWA_URL        = 'https://remainder-buddy.vercel.app';
const ICON_URL       = PWA_URL + '/app-icon.jpg';
const ALLOWED_ORIGIN = PWA_URL;
const FCM_BATCH_SIZE = 500;

const TAG_TITLES = {
  notice:       'New Notice \u{1F4CC}',
  question:     'New Question \u{2753}',
  notes:        'Notes Shared \u{1F4DD}',
  meme:         'New Meme \u{1F602}',
  tip:          'New Tip \u{1F4A1}',
  announcement: 'Announcement \u{1F4E2}',
};

module.exports = async (req, res) => {
  // CORS
  res.setHeader('Access-Control-Allow-Origin',  ALLOWED_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST')   return res.status(405).json({ error: 'Method not allowed' });

  let db, messaging;
  try {
    ({ db, messaging } = initAdmin());
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }

  const { title, heroAlias, tag, postId, posterToken, uid } = req.body || {};
  if (!title || !heroAlias || !postId) {
    return res.status(400).json({ error: 'title, heroAlias, and postId are required' });
  }

  // â”€â”€ Rate limiting: 5-min cooldown per poster UID â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Firestore: post_cooldowns/{uid} â†’ { lastNotifAt: Timestamp }
  // Read â†’ if within 5 min â†’ skip. Otherwise â†’ send â†’ write.
  if (uid) {
    try {
      const cooldownSnap = await db.collection(COOLDOWNS_COL).doc(uid).get();
      if (cooldownSnap.exists) {
        const { lastNotifAt } = cooldownSnap.data();
        if (lastNotifAt) {
          const lastMs  = lastNotifAt.toMillis ? lastNotifAt.toMillis() : Number(lastNotifAt);
          const elapsed = Date.now() - lastMs;
          if (elapsed < COOLDOWN_MS) {
            const waitSec = Math.ceil((COOLDOWN_MS - elapsed) / 1000);
            console.log('[THWIP-POST] Cooldown active, uid=' + uid.slice(0, 8) + '... wait ' + waitSec + 's');
            return res.json({ ok: true, skipped: true, reason: 'cooldown', retryAfterSeconds: waitSec });
          }
        }
      }
    } catch (err) {
      // Non-fatal: if cooldown check fails, still proceed with sending
      console.warn('[THWIP-POST] Cooldown check failed (non-fatal):', err.message);
    }
  }

  // â”€â”€ Collect opted-in FCM tokens from every section â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  let snapshot;
  try {
    snapshot = await db.collection(SECTIONS_COL).get();
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Firestore read failed: ' + err.message });
  }

  const allTokens = new Set();
  for (const sectionDoc of snapshot.docs) {
    const { tokens } = sectionDoc.data();
    if (!tokens || typeof tokens !== 'object') continue;
    for (const [token, tokenData] of Object.entries(tokens)) {
      if (!token) continue;
      // Skip the poster's own device
      if (posterToken && token === posterToken) continue;
      // Opt-out: skip tokens where user explicitly set communityNotifs = false
      // Absent field = default opted IN
      if (tokenData && tokenData.communityNotifs === false) continue;
      allTokens.add(token);
    }
  }

  if (allTokens.size === 0) {
    return res.json({ ok: true, sent: 0, failed: 0, message: 'No opted-in tokens found' });
  }

  // â”€â”€ Build notification â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const tagTitle  = TAG_TITLES[tag] || 'New Post \u{1F577}';
  const rawBody   = heroAlias + ': ' + title;
  const notifBody = rawBody.length > 100 ? rawBody.slice(0, 97) + '...' : rawBody;
  const deepLink  = PWA_URL + '#community';

  // â”€â”€ Fan-out in batches of 500 (FCM multicast limit) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const tokenArray = [...allTokens];
  let sent = 0, failed = 0;

  for (let i = 0; i < tokenArray.length; i += FCM_BATCH_SIZE) {
    const batchTokens = tokenArray.slice(i, i + FCM_BATCH_SIZE);
    const multicastMsg = {
      tokens: batchTokens,
      webpush: {
        notification: {
          title:    tagTitle,
          body:     notifBody,
          icon:     ICON_URL,
          badge:    ICON_URL,
          // FCM tag deduplicates: same postId can never fire twice on a device
          tag:      'thwip-post-' + postId,
          renotify: false,
        },
        fcmOptions: { link: deepLink },
      },
      data: {
        type:      'community_post',
        postId:    String(postId),
        tag:       String(tag || 'question'),
        heroAlias: String(heroAlias),
        url:       deepLink,
      },
    };

    try {
      const result = await messaging.sendEachForMulticast(multicastMsg);
      sent   += result.successCount;
      failed += result.failureCount;
      console.log('[THWIP-POST] Batch ' + (Math.floor(i / FCM_BATCH_SIZE) + 1) + ': ' + result.successCount + ' sent, ' + result.failureCount + ' failed');
    } catch (err) {
      console.error('[THWIP-POST] FCM batch error:', err.message);
      failed += batchTokens.length;
    }
  }

  // â”€â”€ Write cooldown timestamp AFTER sending â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  if (uid) {
    try {
      await db.collection(COOLDOWNS_COL).doc(uid).set(
        { uid, lastNotifAt: FieldValue.serverTimestamp() },
        { merge: true }
      );
    } catch (err) {
      console.warn('[THWIP-POST] Cooldown write failed (non-fatal):', err.message);
    }
  }

  const preview = title.length > 40 ? title.slice(0, 37) + '...' : title;
  console.log('[THWIP-POST] "' + preview + '" by ' + heroAlias + ' -> ' + sent + '/' + allTokens.size + ' delivered');
  return res.json({ ok: true, sent, failed, total: allTokens.size });
};

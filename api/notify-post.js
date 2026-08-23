/**
 * api/notify-post.js — Vercel Serverless Function
 *
 * Called by the client immediately after a community post is created.
 *
 * POST /api/notify-post
 * Body: { title, heroAlias, tag, postId, posterToken }
 */

'use strict';

const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore }                  = require('firebase-admin/firestore');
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
const PWA_URL        = 'https://remainder-buddy.vercel.app';
const ICON_URL       = ${PWA_URL}/app-icon.jpg;
const ALLOWED_ORIGIN = PWA_URL;
const FCM_BATCH_SIZE = 500;

const TAG_TITLES = {
  notice:       'New Notice 📌',
  question:     'New Question ❓',
  notes:        'Notes Shared 📝',
  meme:         'New Meme 😂',
  tip:          'New Tip 💡',
  announcement: 'Announcement 📢',
};

module.exports = async (req, res) => {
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

  const { title, heroAlias, tag, postId, posterToken } = req.body || {};
  if (!title || !heroAlias || !postId) {
    return res.status(400).json({ error: 'title, heroAlias, and postId are required' });
  }

  let snapshot;
  try {
    snapshot = await db.collection(SECTIONS_COL).get();
  } catch (err) {
    return res.status(500).json({ ok: false, error: Firestore read failed:  });
  }

  const allTokens = new Set();
  for (const sectionDoc of snapshot.docs) {
    const { tokens } = sectionDoc.data();
    if (!tokens || typeof tokens !== 'object') continue;
    for (const token of Object.keys(tokens)) {
      if (!token) continue;
      if (posterToken && token === posterToken) continue; // skip poster's own device
      allTokens.add(token);
    }
  }

  if (allTokens.size === 0) {
    return res.json({ ok: true, sent: 0, failed: 0, message: 'No other tokens found' });
  }

  const tagTitle   = TAG_TITLES[tag] || 'New Post 🕷️';
  const rawBody    = ${heroAlias}: ;
  const notifBody  = rawBody.length > 100 ? rawBody.slice(0, 97) + '...' : rawBody;
  const deepLink   = ${PWA_URL}#community;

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
          tag:      	hwip-post-,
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
      console.log([THWIP-POST] Batch :  sent,  failed);
    } catch (err) {
      console.error('[THWIP-POST] FCM batch error:', err.message);
      failed += batchTokens.length;
    }
  }

  console.log([THWIP-POST] "" by  -> / delivered);
  return res.json({ ok: true, sent, failed, total: allTokens.size });
};

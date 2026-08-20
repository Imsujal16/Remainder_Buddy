/**
 * api/refresh-token.js
 *
 * Called automatically by the service worker when the browser/OS rotates
 * the FCM push subscription (pushsubscriptionchange event).
 *
 * Atomically swaps oldToken → newToken in every section doc that has it.
 * Students NEVER need to re-open the app.
 */

'use strict';

const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore, FieldValue }      = require('firebase-admin/firestore');

function initAdmin() {
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT env var is missing');
    initializeApp({ credential: cert(JSON.parse(raw)) });
  }
  return { db: getFirestore() };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', 'https://remainder-buddy.vercel.app');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { oldToken, newToken, section } = req.body || {};

  if (!newToken) return res.status(400).json({ error: 'newToken is required' });

  let db;
  try {
    ({ db } = initAdmin());
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }

  try {
    const snapshot = await db.collection('sections').get();
    const batch = db.batch();
    let swapped = 0;

    for (const doc of snapshot.docs) {
      const data = doc.data();
      const tokens = data.tokens || {};

      // If oldToken known, swap it. Otherwise skip (new registration handled by client).
      if (oldToken && tokens[oldToken]) {
        const tokenData = tokens[oldToken];
        batch.update(doc.ref, {
          [`tokens.${oldToken}`]: FieldValue.delete(),
          [`tokens.${newToken}`]: { ...tokenData, refreshedAt: new Date().toISOString() },
        });
        swapped++;
        console.log(`[THWIP] 🔄 Token swapped in ${doc.id}: ${oldToken.slice(0,12)}… → ${newToken.slice(0,12)}…`);
      }
    }

    if (swapped > 0) {
      await batch.commit();
    }

    return res.json({ ok: true, swapped });

  } catch (err) {
    console.error('[THWIP] refresh-token error:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
};

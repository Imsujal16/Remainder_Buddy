const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const fs = require('fs');

const keyFile = fs.existsSync('./serviceAccountKey.json.json') 
  ? './serviceAccountKey.json.json' 
  : './serviceAccountKey.json';

const serviceAccount = require(keyFile);

if (!getApps().length) {
  initializeApp({ credential: cert(serviceAccount) });
}

const db = getFirestore();
const messaging = getMessaging();

const PWA_URL  = 'https://remainder-buddy.vercel.app';
const ICON_URL = `${PWA_URL}/app-icon.jpg`;

async function sendUrgentSignInNotification() {
  console.log('🔍 Gathering unsigned devices for authentication deadline notice...');

  // 1. Get all signed tokens
  const signedTokens = new Set();
  const uSnap = await db.collection('users').get();
  uSnap.forEach(d => {
    const u = d.data();
    if (u.fcmToken) signedTokens.add(u.fcmToken);
  });

  // 2. Collect unsigned tokens
  const sSnap = await db.collection('sections').get();
  const unsignedList = [];
  const seenTokens = new Set();

  sSnap.forEach(d => {
    const sec = d.id;
    const tokens = d.data().tokens || {};
    for (const [t, data] of Object.entries(tokens)) {
      if (!t || t.startsWith('mock_') || seenTokens.has(t)) continue;
      seenTokens.add(t);

      if (!signedTokens.has(t)) {
        unsignedList.push({
          token: t,
          name: data?.name || 'Hero',
          section: sec,
        });
      }
    }
  });

  console.log(`🎯 Sending urgent sign-in notice to ${unsignedList.length} unsigned devices...`);

  const title = '⚠️ ACTION REQUIRED: Sign In With College ID! 🎓🕸️';
  const body  = 'Hey Hero! Please sign in with your @bmu.edu.in ID in Settings. Unverified guest access will be blocked after this week. Tap to secure your account!';

  let successCount = 0;
  let failCount = 0;

  const results = await Promise.allSettled(
    unsignedList.map(async ({ token, name, section }) => {
      const message = {
        token,
        webpush: {
          notification: {
            title,
            body,
            icon: ICON_URL,
            badge: ICON_URL,
            tag: `thwip-auth-deadline-${Date.now()}`,
          },
          fcmOptions: { link: PWA_URL },
        },
        data: {
          url: PWA_URL,
          type: 'signin_deadline_notice',
          timestamp: String(Date.now()),
        },
      };

      try {
        await messaging.send(message);
        console.log(`✅ Delivered to: ${name.padEnd(22)} (${section})`);
        return { success: true };
      } catch (err) {
        console.error(`❌ Failed for: ${name.padEnd(22)} (${section}):`, err.code || err.message);
        return { success: false, error: err.code };
      }
    })
  );

  results.forEach(r => {
    if (r.value?.success) successCount++;
    else failCount++;
  });

  console.log('==============================================');
  console.log(`🎉 SIGN-IN DEADLINE BROADCAST SUMMARY:`);
  console.log(`   ✅ Successfully Delivered: ${successCount}`);
  console.log(`   ❌ Stale / Failed Tokens:  ${failCount}`);
  console.log('==============================================');
}

sendUrgentSignInNotification();

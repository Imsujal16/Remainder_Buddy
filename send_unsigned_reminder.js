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

async function sendUnsignedReminder() {
  console.log('🔍 Identifying unsigned devices...');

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

  console.log(`🎯 Found ${unsignedList.length} unsigned devices to notify:`);
  unsignedList.forEach((u, i) => console.log(`   ${i + 1}. ${u.name.padEnd(25)} (${u.section})`));

  const title = 'SIGN IN WITH BMU MAIL! 🎓🕸️';
  const body  = 'Hey Hero! Sign in with your @bmu.edu.in Google ID in Settings to unlock Task-Slinger AI plans & Spider-Web Community. Tap to suit up!';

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
            tag: `thwip-signin-reminder-${Date.now()}`,
          },
          fcmOptions: { link: PWA_URL },
        },
        data: {
          url: PWA_URL,
          type: 'signin_reminder',
          timestamp: String(Date.now()),
        },
      };

      try {
        await messaging.send(message);
        console.log(`✅ Sent to ${name.padEnd(22)} (${section})`);
        return { success: true };
      } catch (err) {
        console.error(`❌ Failed for ${name} (${section}):`, err.code || err.message);
        return { success: false, error: err.code };
      }
    })
  );

  results.forEach(r => {
    if (r.value?.success) successCount++;
    else failCount++;
  });

  console.log('==============================================');
  console.log(`🎉 UNSIGNED REMINDER SUMMARY:`);
  console.log(`   ✅ Delivered to Unsigned Users: ${successCount}`);
  console.log(`   ❌ Failed / Stale Tokens:       ${failCount}`);
  console.log('==============================================');
}

sendUnsignedReminder();

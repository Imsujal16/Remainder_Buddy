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

async function broadcastWelcome() {
  console.log('🚀 Preparing to broadcast welcome notification...');

  const sectionsSnap = await db.collection('sections').get();
  const tokensSet = new Set();
  const tokenList = [];

  sectionsSnap.forEach(doc => {
    const tokens = doc.data().tokens || {};
    for (const [t, data] of Object.entries(tokens)) {
      if (t && !tokensSet.has(t) && !t.startsWith('mock_')) {
        tokensSet.add(t);
        tokenList.push({ token: t, name: data?.name || 'Hero', section: doc.id });
      }
    }
  });

  console.log(`📡 Found ${tokenList.length} unique real push tokens.`);

  const title = 'THE BMU SQUAD GROWS! 🕸️🚀';
  const body  = 'Welcome to all new Spider-Heroes and Spider-Heroines! 10-min lecture reminders & Task-Slinger AI are ready for duty.';

  let successCount = 0;
  let failCount = 0;

  const results = await Promise.allSettled(
    tokenList.map(async ({ token, name, section }) => {
      const message = {
        token,
        webpush: {
          notification: {
            title,
            body,
            icon: ICON_URL,
            badge: ICON_URL,
            tag: `thwip-welcome-${Date.now()}`,
          },
          fcmOptions: { link: PWA_URL },
        },
        data: {
          url: PWA_URL,
          type: 'welcome_broadcast',
          timestamp: String(Date.now()),
        },
      };

      try {
        await messaging.send(message);
        console.log(`✅ Sent to ${name.padEnd(20)} (${section})`);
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
  console.log(`🎉 BROADCAST SUMMARY:`);
  console.log(`   ✅ Successfully Delivered: ${successCount}`);
  console.log(`   ❌ Failed / Stale Tokens: ${failCount}`);
  console.log('==============================================');
}

broadcastWelcome();

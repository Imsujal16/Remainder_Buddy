const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');

const serviceAccount = require('./serviceAccountKey.json.json');

initializeApp({
  credential: cert(serviceAccount),
});

const db = getFirestore();
const messaging = getMessaging();

async function runTest() {
  console.log('🔍 Checking Firestore for registered tokens...');

  let tokens = [];

  // 1. Check sections collection
  const sectionsSnap = await db.collection('sections').get();
  console.log(`Found ${sectionsSnap.size} section document(s).`);

  sectionsSnap.forEach(doc => {
    const data = doc.data();
    console.log(`- Section "${doc.id}":`, Object.keys(data.tokens || {}).length, 'token(s)');
    if (data.tokens) {
      for (const t of Object.keys(data.tokens)) {
        tokens.push({ token: t, source: `sections/${doc.id}` });
      }
    }
  });

  // 2. Check schedules collection (legacy)
  const schedulesSnap = await db.collection('schedules').get();
  if (!schedulesSnap.empty) {
    console.log(`Found ${schedulesSnap.size} schedule document(s) in legacy collection.`);
    schedulesSnap.forEach(doc => {
      tokens.push({ token: doc.id, source: 'schedules' });
    });
  }

  if (tokens.length === 0) {
    console.log('⚠️ No tokens found in Firestore! Please open the app and confirm subjects or complete onboarding.');
    return;
  }

  console.log(`\n🚀 Sending test notification to ${tokens.length} token(s)...`);

  for (const { token, source } of tokens) {
    console.log(`Sending to token (${source}): ${token.slice(0, 20)}...`);
    const message = {
      token: token,
      notification: {
        title: 'THWIP! Test Notification 🕷️',
        body: 'Spider-Sense test alert! Push notifications are working perfectly! 🕸️',
      },
      webpush: {
        notification: {
          title: 'THWIP! Test Notification 🕷️',
          body: 'Spider-Sense test alert! Push notifications are working perfectly! 🕸️',
          icon: 'https://remainder-buddy.vercel.app/crouch.png',
          badge: 'https://remainder-buddy.vercel.app/crouch.png',
          vibrate: [300, 100, 300],
          tag: 'thwip-test-notification',
          timestamp: Date.now(),
        },
        fcmOptions: {
          link: 'https://remainder-buddy.vercel.app',
        },
      },
    };

    try {
      const response = await messaging.send(message);
      console.log(`✅ SUCCESS! Message ID: ${response}`);
    } catch (err) {
      console.error(`❌ FAILED for ${token.slice(0, 15)}:`, err.message);
    }
  }
}

runTest().catch(console.error);

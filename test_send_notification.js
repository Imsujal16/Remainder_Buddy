const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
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
  const staleTokens = [];

  // 1. Check sections collection
  const sectionsSnap = await db.collection('sections').get();
  console.log(`Found ${sectionsSnap.size} section document(s).`);

  for (const doc of sectionsSnap.docs) {
    const data = doc.data();
    const docTokens = data.tokens || {};
    const tokenKeys = Object.keys(docTokens);
    console.log(`- Section "${doc.id}":`, tokenKeys.length, 'token(s)');
    
    for (const [t, tData] of Object.entries(docTokens)) {
      if (t.startsWith('dev_') || !t) {
        // Queue dummy/invalid dev_ tokens for deletion
        staleTokens.push({ docRef: doc.ref, token: t, reason: 'Dummy dev_ token' });
      } else {
        const userName = tData?.name || 'Hero (Anonymous)';
        tokens.push({ token: t, source: `sections/${doc.id}`, docRef: doc.ref, name: userName });
      }
    }
  }

  // 2. Check schedules collection (legacy)
  const schedulesSnap = await db.collection('schedules').get();
  if (!schedulesSnap.empty) {
    console.log(`Found ${schedulesSnap.size} schedule document(s) in legacy collection.`);
    for (const doc of schedulesSnap.docs) {
      if (doc.id.startsWith('dev_')) {
        await doc.ref.delete();
      } else {
        tokens.push({ token: doc.id, source: 'schedules', docRef: doc.ref, name: 'Legacy Student' });
      }
    }
  }

  if (tokens.length === 0) {
    console.log('⚠️ No valid FCM tokens found in Firestore!');
  } else {
    console.log(`\n🚀 Sending test notification to ${tokens.length} valid FCM token(s)...`);

    for (const { token, source, docRef, name } of tokens) {
      console.log(`Sending to "${name}" (${source}) […${token.slice(-8)}]:`);
      const message = {
        token: token,
        // NO top-level notification field — that causes FCM to auto-display
        // a notification BEFORE the service worker runs, resulting in duplicates.
        // webpush.notification is the only display config needed.
        webpush: {
          notification: {
            title: 'THWIP! Test Notification 🕷️',
            body: 'hey everything fine',
            icon: 'https://remainder-buddy.vercel.app/app-icon.jpg',
            badge: 'https://remainder-buddy.vercel.app/app-icon.jpg',
            tag: 'thwip-test',
          },
          fcmOptions: {
            link: 'https://remainder-buddy.vercel.app',
          },
        },
        data: {
          title: 'THWIP! Test Notification 🕷️',
          body: 'hey everything fine',
          url: 'https://remainder-buddy.vercel.app',
          type: 'test',
        },
      };

      try {
        const response = await messaging.send(message);
        console.log(`✅ SUCCESS! Message ID: ${response}`);
      } catch (err) {
        console.error(`❌ FAILED for ${token.slice(0, 15)}:`, err.message);
        if (
          err.code === 'messaging/registration-token-not-registered' ||
          err.code === 'messaging/invalid-registration-token' ||
          err.message.includes('not a valid FCM registration token') ||
          err.message.includes('Device unregistered') ||
          err.message.includes('NotRegistered')
        ) {
          staleTokens.push({ docRef, token, reason: err.message });
        }
      }
    }
  }

  // Purge all stale/unregistered/dev_ tokens from Firestore
  if (staleTokens.length > 0) {
    console.log(`\n🧹 Purging ${staleTokens.length} dead/dummy token(s) from Firestore...`);
    const batch = db.batch();
    for (const { docRef, token, reason } of staleTokens) {
      console.log(`  - Deleting token …${token.slice(-10)} (${reason})`);
      batch.update(docRef, { [`tokens.${token}`]: FieldValue.delete() });
    }
    await batch.commit();
    console.log('✅ Firestore cleaned up successfully!');
  }
}

runTest().catch(console.error);

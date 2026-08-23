const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const fs = require('fs');

const keyFile = fs.existsSync('./serviceAccountKey.json.json') 
  ? './serviceAccountKey.json.json' 
  : './serviceAccountKey.json';

const serviceAccount = require(keyFile);

if (!getApps().length) {
  initializeApp({ credential: cert(serviceAccount) });
}

const db = getFirestore();

function formatRelativeTime(date) {
  if (!date) return 'Unknown';
  const now = new Date();
  const diffMs = now - date;
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHour < 24) return `${diffHour}h ${diffMin % 60}m ago`;
  return `${diffDay}d ago (${date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })})`;
}

async function getFullActivityReport() {
  try {
    const usersMap = {};

    // 1. Fetch Users
    const uSnap = await db.collection('users').get();
    for (const doc of uSnap.docs) {
      const u = doc.data();
      const uid = doc.id;
      let latestTs = null;
      let latestAction = 'Profile Setup';

      if (u.updatedAt) latestTs = u.updatedAt.toDate ? u.updatedAt.toDate() : new Date(u.updatedAt);
      else if (u.createdAt) latestTs = u.createdAt.toDate ? u.createdAt.toDate() : new Date(u.createdAt);

      // Check assignments subcollection for sync / AI activity
      try {
        const aSnap = await doc.ref.collection('assignments').get();
        aSnap.forEach(ad => {
          const aData = ad.data();
          if (aData.syncedAt) {
            const aDate = aData.syncedAt.toDate ? aData.syncedAt.toDate() : new Date(aData.syncedAt);
            if (!latestTs || aDate > latestTs) {
              latestTs = aDate;
              latestAction = 'Classroom Sync (Task-Slinger)';
            }
          }
          if (aData.aiGeneratedAt) {
            const aiDate = aData.aiGeneratedAt.toDate ? aData.aiGeneratedAt.toDate() : new Date(aData.aiGeneratedAt);
            if (!latestTs || aiDate > latestTs) {
              latestTs = aiDate;
              latestAction = `AI Analyzed: "${(aData.title || '').slice(0, 30)}"`;
            }
          }
        });
      } catch (e) {}

      usersMap[uid] = {
        uid,
        email: u.email || 'N/A',
        name: u.displayName || u.name || 'No Name',
        alias: u.heroAlias || 'No Alias',
        batch: u.batch || 'N/A',
        branch: u.branch || 'N/A',
        fcmToken: u.fcmToken || '',
        lastActive: latestTs,
        lastAction: latestAction,
      };
    }

    // 2. Fetch Posts & Comments
    const pSnap = await db.collection('posts').get();
    for (const pDoc of pSnap.docs) {
      const p = pDoc.data();
      const pDate = p.createdAt ? (p.createdAt.toDate ? p.createdAt.toDate() : new Date(p.createdAt)) : null;
      if (p.uid && usersMap[p.uid] && pDate) {
        if (!usersMap[p.uid].lastActive || pDate > usersMap[p.uid].lastActive) {
          usersMap[p.uid].lastActive = pDate;
          usersMap[p.uid].lastAction = `Created Post: "${(p.title || '').slice(0, 35)}"`;
        }
      }

      // Check comments
      try {
        const cSnap = await pDoc.ref.collection('comments').get();
        cSnap.forEach(cDoc => {
          const c = cDoc.data();
          const cDate = c.createdAt ? (c.createdAt.toDate ? c.createdAt.toDate() : new Date(c.createdAt)) : null;
          if (c.uid && usersMap[c.uid] && cDate) {
            if (!usersMap[c.uid].lastActive || cDate > usersMap[c.uid].lastActive) {
              usersMap[c.uid].lastActive = cDate;
              usersMap[c.uid].lastAction = `Commented: "${(c.text || '').slice(0, 30)}"`;
            }
          }
        });
      } catch (e) {}
    }

    // 3. Fetch Sections & FCM Tokens
    const secDevices = [];
    const sSnap = await db.collection('sections').get();
    sSnap.forEach(doc => {
      const secId = doc.id;
      const tokens = doc.data().tokens || {};
      for (const [t, data] of Object.entries(tokens)) {
        const tData = data || {};
        const regTime = tData.registeredAt ? (tData.registeredAt.toDate ? tData.registeredAt.toDate() : new Date(tData.registeredAt)) : null;
        secDevices.push({
          name: tData.name || 'Anonymous Hero',
          section: secId,
          chosenSubjects: tData.chosenSubjects || [],
          token: t.slice(0, 10) + '...',
          lastActive: regTime,
          lastAction: 'App Open / Token Refresh',
        });
      }
    });

    console.log('JSON_START');
    console.log(JSON.stringify({
      authUsers: Object.values(usersMap).sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0)),
      secDevices: secDevices.sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0)),
    }, null, 2));
    console.log('JSON_END');

  } catch (err) {
    console.error('Error generating report:', err);
  }
}

getFullActivityReport();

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

async function getLiveActivity() {
  const usersByToken = {};
  const usersByUid = {};
  const uSnap = await db.collection('users').get();
  
  for (const doc of uSnap.docs) {
    const u = doc.data();
    let latestTs = u.updatedAt?.toDate ? u.updatedAt.toDate() : (u.createdAt?.toDate ? u.createdAt.toDate() : null);
    let latestAction = 'Profile Session';
    
    try {
      const aSnap = await doc.ref.collection('assignments').get();
      aSnap.forEach(ad => {
        const adData = ad.data();
        const aDate = adData.syncedAt?.toDate ? adData.syncedAt.toDate() : null;
        if (aDate && (!latestTs || aDate > latestTs)) {
          latestTs = aDate;
          latestAction = 'Classroom Sync (Task-Slinger)';
        }
        const aiDate = adData.aiGeneratedAt?.toDate ? adData.aiGeneratedAt.toDate() : null;
        if (aiDate && (!latestTs || aiDate > latestTs)) {
          latestTs = aiDate;
          latestAction = `AI Analyzed: "${(adData.title || '').slice(0, 20)}"`;
        }
      });
    } catch(e) {}

    const obj = {
      uid: doc.id,
      email: u.email,
      name: u.displayName || u.name,
      alias: u.heroAlias || 'No Alias',
      batch: u.batch || 'N/A',
      branch: u.branch || 'N/A',
      fcmToken: u.fcmToken || '',
      lastActive: latestTs,
      lastAction: latestAction,
    };
    if (u.fcmToken) usersByToken[u.fcmToken] = obj;
    usersByUid[doc.id] = obj;
  }

  const pSnap = await db.collection('posts').get();
  for (const pDoc of pSnap.docs) {
    const p = pDoc.data();
    const pDate = p.createdAt?.toDate ? p.createdAt.toDate() : null;
    if (p.uid && usersByUid[p.uid] && pDate) {
      if (!usersByUid[p.uid].lastActive || pDate > usersByUid[p.uid].lastActive) {
        usersByUid[p.uid].lastActive = pDate;
        usersByUid[p.uid].lastAction = `Posted: "${(p.title || '').slice(0, 25)}"`;
      }
    }
  }

  const masterList = [];
  const sSnap = await db.collection('sections').get();

  sSnap.forEach(doc => {
    const sec = doc.id;
    const tokens = doc.data().tokens || {};
    for (const [t, data] of Object.entries(tokens)) {
      if (!t) continue;
      const tData = data || {};
      const regTime = tData.registeredAt?.toDate ? tData.registeredAt.toDate() : (tData.registeredAt ? new Date(tData.registeredAt) : null);
      
      const authUser = usersByToken[t] || null;
      let latestTime = regTime;
      let latestAction = 'App Open / Token Refresh';

      if (authUser && authUser.lastActive && (!latestTime || authUser.lastActive > latestTime)) {
        latestTime = authUser.lastActive;
        latestAction = authUser.lastAction;
      }

      masterList.push({
        token: t.slice(0, 10) + '...',
        name: tData.name || authUser?.name || 'Anonymous Hero',
        alias: authUser?.alias || tData.name || 'Hero',
        section: sec,
        isAuth: !!authUser,
        email: authUser ? authUser.email : 'Not Linked',
        lastActive: latestTime,
        lastAction: latestAction,
      });
    }
  });

  for (const [uid, au] of Object.entries(usersByUid)) {
    const alreadyInList = masterList.some(m => m.email && m.email.toLowerCase() === au.email.toLowerCase());
    if (!alreadyInList) {
      masterList.push({
        token: 'N/A',
        name: au.name,
        alias: au.alias,
        section: `${au.batch}-${au.branch}`,
        isAuth: true,
        email: au.email,
        lastActive: au.lastActive,
        lastAction: au.lastAction,
      });
    }
  }

  const todayStr = new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });

  const todayList = masterList.filter(u => {
    if (!u.lastActive) return false;
    const dStr = u.lastActive.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' });
    return dStr === todayStr;
  });

  todayList.sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0));

  console.log(`=== ACTIVE USERS TODAY (${todayStr}): ${todayList.length} ===`);
  todayList.forEach((u, i) => {
    const tStr = u.lastActive.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' });
    console.log(`${(i+1).toString().padStart(2, ' ')} | ${u.name.padEnd(20)} | ${u.section.padEnd(16)} | ${u.isAuth ? '✅ Auth' : '❌ Anon'} | ${u.email.padEnd(33)} | ${tStr} | ${u.lastAction}`);
  });

  console.log(`\n=== ALL USERS SORTED BY LAST ACTIVE (TOTAL: ${masterList.length}) ===`);
  masterList.sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0));
  masterList.slice(0, 20).forEach((u, i) => {
    const tStr = u.lastActive ? u.lastActive.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'Never';
    console.log(`${(i+1).toString().padStart(2, ' ')} | ${u.name.padEnd(20)} | ${u.section.padEnd(16)} | ${u.isAuth ? '✅ Auth' : '❌ Anon'} | ${u.email.padEnd(33)} | ${tStr} | ${u.lastAction}`);
  });
}

getLiveActivity();

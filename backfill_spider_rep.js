/**
 * backfill_spider_rep.js
 * One-time script: tallies upvotes/thwips from all posts per author
 * and writes the total as spiderRep to their Firestore user profile.
 *
 * Run from project root:
 *   node backfill_spider_rep.js
 */

const { initializeApp, cert, getApps } = require("firebase-admin/app");
const { getFirestore }                  = require("firebase-admin/firestore");
const fs = require("fs");

const keyFile = fs.existsSync("./serviceAccountKey.json.json")
  ? "./serviceAccountKey.json.json"
  : "./serviceAccountKey.json";

const serviceAccount = require(keyFile);
if (!getApps().length) {
  initializeApp({ credential: cert(serviceAccount) });
}
const db = getFirestore();

async function run() {
  console.log("Spider-Rep Backfill Starting...\n");

  // 1. Fetch all posts
  const postsSnap = await db.collection("posts").get();
  console.log(`Fetched ${postsSnap.size} posts`);

  // 2. Tally rep per uid (supports old upvotes + new thwips schema)
  const repMap = {};
  postsSnap.forEach(doc => {
    const p = doc.data();
    if (!p.uid || p.isDeleted === true) return;
    // old posts: upvotes field. new posts: thwips field. splats reduce score.
    const votes = (p.thwips || 0) + (p.upvotes || 0) - (p.splats || 0);
    if (votes <= 0) return;
    repMap[p.uid] = (repMap[p.uid] || 0) + votes;
  });

  // 3. Try comment thwips too (needs collectionGroup)
  try {
    const cSnap = await db.collectionGroup("comments").get();
    console.log(`Fetched ${cSnap.size} comments`);
    cSnap.forEach(doc => {
      const c = doc.data();
      if (!c.uid || c.isDeleted === true) return;
      const votes = (c.thwips || 0) - (c.splats || 0);
      if (votes <= 0) return;
      repMap[c.uid] = (repMap[c.uid] || 0) + votes;
    });
  } catch (e) {
    console.log("Comments collectionGroup skipped:", e.message);
  }

  const uids = Object.keys(repMap);
  if (!uids.length) { console.log("No rep to assign. Done!"); return; }

  // 4. Preview
  console.log("\n--- Preview ---");
  uids.forEach(uid => console.log(`  ${uid.slice(0,10)}...  =>  +${repMap[uid]} THWIPS`));
  console.log(`\nWill update ${uids.length} users. Writing in 3s... (Ctrl+C to abort)\n`);
  await new Promise(r => setTimeout(r, 3000));

  // 5. Write to Firestore
  let updated = 0, skipped = 0;
  for (const uid of uids) {
    const rep = repMap[uid];
    const ref  = db.collection("users").doc(uid);
    const snap = await ref.get();
    if (!snap.exists) { console.log(`  SKIP: no profile for ${uid.slice(0,10)}`); skipped++; continue; }
    const current = snap.data().spiderRep || 0;
    if (current > 0) { console.log(`  SKIP: ${uid.slice(0,10)} already has ${current} rep`); skipped++; continue; }
    await ref.update({ spiderRep: rep });
    console.log(`  OK: ${uid.slice(0,10)}  =>  spiderRep=${rep}`);
    updated++;
  }

  console.log(`\nDone! Updated: ${updated}  Skipped: ${skipped}`);
  console.log("Spider-Reps assigned successfully!");
}

run().catch(e => { console.error("FAILED:", e); process.exit(1); });
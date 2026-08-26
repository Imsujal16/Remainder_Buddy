/**
 * community.js - Spider-Web Community (Phase 4: Full Social Upgrade)
 *
 * KEY DESIGN DECISIONS:
 * - All filtering of isDeleted is done CLIENT-SIDE to avoid composite index requirements
 * - where() + orderBy() on different fields requires Firestore composite indexes
 * - To stay on Spark free plan with zero Firebase Console setup, we fetch & filter locally
 */

import { initializeApp, getApps }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getFirestore,
  collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc,
  query, orderBy, limit, where,
  arrayUnion, arrayRemove,
  serverTimestamp, increment,
  onSnapshot,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyBuaVKFmO_XEZ12q8Ro2kdiQ7FkecQiYcA",
  authDomain:        "slinger-buddy.firebaseapp.com",
  projectId:         "slinger-buddy",
  storageBucket:     "slinger-buddy.firebasestorage.app",
  messagingSenderId: "219750102323",
  appId:             "1:219750102323:web:7e6353ab48422521d7fa46",
};

const _app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
const _db  = getFirestore(_app);

const POSTS_COL    = 'posts';
const CHATS_COL    = 'chats';
const USERS_COL    = 'users';
const REPORTS_COL  = 'reports';
const MOD_APPS_COL = 'mod_applications';
const PAGE_SIZE    = 15;

// -- Admin emails --------------------------------------------------------------
export const ADMIN_EMAILS = [
  'sujal.jaiswal.24cse@bmu.edu.in',
  'jaiswalsujal51@gmail.com',
];
export function isAdminEmail(email) {
  return ADMIN_EMAILS.includes((email || '').toLowerCase().trim());
}

// -- Tag config ----------------------------------------------------------------
export const TAG_DISPLAY = {
  notice:       { icon: '??', label: 'NOTICE'         },
  question:     { icon: '?', label: 'QUESTION'        },
  notes:        { icon: '??', label: 'NOTES'           },
  meme:         { icon: '??', label: 'MEME'            },
  tip:          { icon: '??', label: 'TIP'             },
  vent:         { icon: '???', label: 'VENT'           },
  announcement: { icon: '??', label: 'ANNOUNCE'        },
  studygroup:   { icon: '??', label: 'STUDY GROUP'     },
};

export const TAGS = [
  { id: 'all',          icon: '??', label: 'ALL'          },
  { id: 'notice',       icon: '??', label: 'NOTICE'       },
  { id: 'question',     icon: '?', label: 'QUESTION'      },
  { id: 'notes',        icon: '??', label: 'NOTES'         },
  { id: 'meme',         icon: '??', label: 'MEME'          },
  { id: 'tip',          icon: '??', label: 'TIP'           },
  { id: 'vent',         icon: '???', label: 'VENT'         },
  { id: 'announcement', icon: '??', label: 'ANNOUNCE'      },
  { id: 'studygroup',   icon: '??', label: 'STUDY GROUP'   },
];

export const TAG_COLORS = {
  notice:       { bg: '#1565C0', text: '#fff' },
  question:     { bg: '#E65100', text: '#fff' },
  notes:        { bg: '#2E7D32', text: '#fff' },
  meme:         { bg: '#F5E642', text: '#111' },
  tip:          { bg: '#6A1B9A', text: '#fff' },
  vent:         { bg: '#4A4A4A', text: '#fff' },
  announcement: { bg: '#B52A1D', text: '#fff' },
  studygroup:   { bg: '#00695C', text: '#fff' },
};

// -- Hero Avatars --------------------------------------------------------------
export const HERO_AVATARS = [
  { id: 'peter',   emoji: '???', label: 'Peter Parker'     },
  { id: 'miles',   emoji: '???', label: 'Miles Morales'    },
  { id: 'gwen',    emoji: '??', label: 'Spider-Gwen'      },
  { id: '2099',    emoji: '??', label: 'Spider-Man 2099'  },
  { id: 'iron',    emoji: '??', label: 'Iron Spider'      },
  { id: 'noir',    emoji: '??', label: 'Spider-Man Noir'  },
  { id: 'venom',   emoji: '??', label: 'Venom'            },
  { id: 'scarlet', emoji: '??', label: 'Scarlet Spider'   },
  { id: 'ghost',   emoji: '??', label: 'Ghost-Spider'     },
  { id: 'peni',    emoji: '??', label: 'Peni Parker'      },
  { id: 'ham',     emoji: '??', label: 'Spider-Ham'       },
  { id: 'india',   emoji: '??', label: 'Spider-Man India' },
];

export function getAvatarEmoji(avatarId) {
  const found = HERO_AVATARS.find(a => a.id === avatarId);
  return found ? found.emoji : '???';
}

export function getHeroRank(spiderRep) {
  const r = spiderRep || 0;
  if (r >= 100) return { label: 'Spider-Verse Legend', icon: '??' };
  if (r >= 25)  return { label: 'Web Warrior',         icon: '?'  };
  if (r >= 5)   return { label: 'Neighborhood Hero',   icon: '??' };
  return               { label: 'Rookie Web-Slinger',  icon: '???' };
}

// -- Hot Score -----------------------------------------------------------------
// Supports both old (upvotes) and new (thwips/splats) post schema
function hotScore(post) {
  const ups   = (post.thwips || 0) + (post.upvotes || 0);
  const downs = post.splats || 0;
  const score = ups - downs;
  const ts    = post.createdAt && post.createdAt.toDate
    ? post.createdAt.toDate().getTime() / 1000
    : Date.now() / 1000;
  const sign  = score > 0 ? 1 : score < 0 ? -1 : 0;
  return Math.log10(Math.max(Math.abs(score), 1)) * sign + ts / 45000;
}

// -----------------------------------------------------------------------------
// POSTS  (NO composite indexes needed � isDeleted filtered client-side)
// -----------------------------------------------------------------------------

export async function fetchPosts({ sort = 'hot', tag = 'all', batch = 'all', lastDoc = null } = {}) {
  try {
    // Fetch recent posts � no where() + orderBy() combo to avoid composite index
    const q    = query(collection(_db, POSTS_COL), orderBy('createdAt', 'desc'), limit(PAGE_SIZE * 2));
    const snap = await getDocs(q);
    let   posts = snap.docs.map(d => ({ id: d.id, ...d.data() }));

    // Client-side filters (safe, no index needed)
    posts = posts.filter(p => p.isDeleted !== true);
    if (tag   !== 'all') posts = posts.filter(p => p.tag   === tag);
    if (batch !== 'all') posts = posts.filter(p => p.batch === batch || p.batch === 'all');

    const pinned = posts.filter(p => p.isPinned);
    let   normal = posts.filter(p => !p.isPinned);

    if (sort === 'hot') normal.sort((a, b) => hotScore(b) - hotScore(a));
    if (sort === 'top') normal.sort((a, b) => {
      const aScore = (a.thwips || 0) + (a.upvotes || 0) - (a.splats || 0);
      const bScore = (b.thwips || 0) + (b.upvotes || 0) - (b.splats || 0);
      return bScore - aScore;
    });

    const all = [...pinned, ...normal];
    return { posts: all.slice(0, PAGE_SIZE), lastDoc: snap.docs[snap.docs.length - 1] || null, hasMore: false };
  } catch (e) {
    console.error('[SPIDER-WEB] fetchPosts error:', e);
    return { posts: [], lastDoc: null, hasMore: false };
  }
}

export async function createPost({ uid, heroAlias, avatarId = 'peter', batch, tag, title, body, imageUrl = '' }) {
  const ref = await addDoc(collection(_db, POSTS_COL), {
    uid,
    heroAlias:    heroAlias || 'Anonymous Hero',
    avatarId:     avatarId || 'peter',
    batch:        batch    || 'all',
    tag:          tag      || 'question',
    title:        title.trim(),
    body:         body.trim(),
    imageUrl:     imageUrl.trim(),
    thwips:       0,
    splats:       0,
    thwippedBy:   [],
    splattedBy:   [],
    commentCount: 0,
    isPinned:     false,
    isLocked:     false,
    isDeleted:    false,
    createdAt:    serverTimestamp(),
  });
  try {
    fetch('/api/notify-post', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: title.trim(), heroAlias: heroAlias || 'Anonymous Hero', tag: tag || 'question', postId: ref.id, posterToken: localStorage.getItem('fcm_token') || '', uid: uid || '' }),
    }).catch(() => {});
  } catch (_) {}
  return ref.id;
}

export async function toggleVote(postId, uid, direction) {
  const ref  = doc(_db, POSTS_COL, postId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data      = snap.data();
  // Support old schema (upvotes/upvotedBy) and new schema (thwips/thwippedBy)
  const alreadyUp = (data.thwippedBy || data.upvotedBy || []).includes(uid);
  const alreadyDn = (data.splattedBy || []).includes(uid);
  const updates   = {};
  let td = 0, sd = 0;
  if (direction === 'up') {
    if (alreadyUp) {
      updates.thwippedBy = arrayRemove(uid); td = -1;
      // Also remove from legacy upvotedBy if present
      if ((data.upvotedBy || []).includes(uid)) updates.upvotedBy = arrayRemove(uid);
    } else {
      updates.thwippedBy = arrayUnion(uid); td = 1;
      if (alreadyDn) { updates.splattedBy = arrayRemove(uid); sd = -1; }
    }
  } else {
    if (alreadyDn) {
      updates.splattedBy = arrayRemove(uid); sd = -1;
    } else {
      updates.splattedBy = arrayUnion(uid); sd = 1;
      if (alreadyUp) {
        updates.thwippedBy = arrayRemove(uid); td = -1;
        if ((data.upvotedBy || []).includes(uid)) updates.upvotedBy = arrayRemove(uid);
      }
    }
  }
  if (td !== 0) updates.thwips = increment(td);
  if (sd !== 0) updates.splats = increment(sd);
  await updateDoc(ref, updates);
  if (data.uid && uid !== data.uid) _updateSpiderRep(data.uid, td - sd).catch(() => {});
  const baseThwips = (data.thwips || data.upvotes || 0);
  return { thwips: baseThwips+td, splats: (data.splats||0)+sd, score: baseThwips+td-((data.splats||0)+sd), thwipped: direction==='up'&&!alreadyUp, splatted: direction==='down'&&!alreadyDn };
}

export async function deletePost(postId) {
  await updateDoc(doc(_db, POSTS_COL, postId), { isDeleted: true });
}

// -----------------------------------------------------------------------------
// COMMENTS (threaded)
// -----------------------------------------------------------------------------

export async function fetchComments(postId) {
  try {
    // Single orderBy � no composite index needed
    const q    = query(collection(_db, POSTS_COL, postId, 'comments'), orderBy('createdAt', 'asc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(c => c.isDeleted !== true);
  } catch (e) {
    console.error('[SPIDER-WEB] fetchComments error:', e);
    return [];
  }
}

export async function addComment(postId, { uid, heroAlias, avatarId = 'peter', body, parentId = null, replyToAlias = null }) {
  const payload = {
    uid, heroAlias: heroAlias || 'Anonymous Hero', avatarId: avatarId || 'peter',
    body: body.trim(), parentId: parentId || null, replyToAlias: replyToAlias || null,
    thwips: 0, splats: 0, thwippedBy: [], splattedBy: [], isDeleted: false, createdAt: serverTimestamp(),
  };
  const commentRef = await addDoc(collection(_db, POSTS_COL, postId, 'comments'), payload);
  await updateDoc(doc(_db, POSTS_COL, postId), { commentCount: increment(1) });
  // Mirror for profile history
  addDoc(collection(_db, 'user_comments'), { ...payload, postId, commentId: commentRef.id }).catch(() => {});
  return commentRef.id;
}

export async function toggleCommentVote(postId, commentId, uid, direction) {
  const ref  = doc(_db, POSTS_COL, postId, 'comments', commentId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data();
  const alreadyUp = (data.thwippedBy || []).includes(uid);
  const alreadyDn = (data.splattedBy || []).includes(uid);
  const updates = {};
  let td = 0, sd = 0;
  if (direction === 'up') {
    if (alreadyUp) { updates.thwippedBy = arrayRemove(uid); td = -1; }
    else { updates.thwippedBy = arrayUnion(uid); td = 1; if (alreadyDn) { updates.splattedBy = arrayRemove(uid); sd = -1; } }
  } else {
    if (alreadyDn) { updates.splattedBy = arrayRemove(uid); sd = -1; }
    else { updates.splattedBy = arrayUnion(uid); sd = 1; if (alreadyUp) { updates.thwippedBy = arrayRemove(uid); td = -1; } }
  }
  if (td !== 0) updates.thwips = increment(td);
  if (sd !== 0) updates.splats = increment(sd);
  await updateDoc(ref, updates);
  return { thwips: (data.thwips||0)+td, splats: (data.splats||0)+sd, thwipped: direction==='up'&&!alreadyUp, splatted: direction==='down'&&!alreadyDn };
}

export async function deleteComment(postId, commentId) {
  await updateDoc(doc(_db, POSTS_COL, postId, 'comments', commentId), { isDeleted: true });
  await updateDoc(doc(_db, POSTS_COL, postId), { commentCount: increment(-1) });
}

// -----------------------------------------------------------------------------
// ADMIN � Post moderation
// -----------------------------------------------------------------------------

export async function pinPost(postId, isPinned)   { await updateDoc(doc(_db, POSTS_COL, postId), { isPinned }); }
export async function lockPost(postId, isLocked)  { await updateDoc(doc(_db, POSTS_COL, postId), { isLocked }); }
export async function adminDeletePost(postId)     { await updateDoc(doc(_db, POSTS_COL, postId), { isDeleted: true, deletedByAdmin: true }); }
export async function adminDeleteComment(postId, commentId) {
  await updateDoc(doc(_db, POSTS_COL, postId, 'comments', commentId), { isDeleted: true, deletedByAdmin: true });
  await updateDoc(doc(_db, POSTS_COL, postId), { commentCount: increment(-1) });
}

// -----------------------------------------------------------------------------
// REPORTS (no composite index � filtered client-side)
// -----------------------------------------------------------------------------

export async function reportContent({ reporterUid, targetType, targetId, postId = null, reason, targetAlias = '' }) {
  await addDoc(collection(_db, REPORTS_COL), {
    reporterUid, targetType, targetId, postId, targetAlias, reason,
    status: 'pending', createdAt: serverTimestamp(),
  });
}
export async function fetchReports() {
  try {
    // No where() + orderBy() combo � fetch all and filter client-side
    const snap = await getDocs(query(collection(_db, REPORTS_COL), orderBy('createdAt', 'desc'), limit(50)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => r.status === 'pending');
  } catch (e) { console.error('[SPIDER-WEB] fetchReports error:', e); return []; }
}
export async function resolveReport(reportId, status = 'resolved') {
  await updateDoc(doc(_db, REPORTS_COL, reportId), { status });
}

// -----------------------------------------------------------------------------
// MOD APPLICATIONS
// -----------------------------------------------------------------------------

export async function submitModApplication({ uid, heroAlias, email, reason }) {
  await setDoc(doc(_db, MOD_APPS_COL, uid), { uid, heroAlias, email, reason: reason.trim(), status: 'pending', createdAt: serverTimestamp() });
}
export async function fetchModApplications() {
  try {
    const snap = await getDocs(query(collection(_db, MOD_APPS_COL), orderBy('createdAt', 'desc'), limit(20)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(a => a.status === 'pending');
  } catch (e) { console.error('[SPIDER-WEB] fetchModApplications error:', e); return []; }
}
export async function respondModApplication(uid, status) {
  await updateDoc(doc(_db, MOD_APPS_COL, uid), { status });
}

// -----------------------------------------------------------------------------
// HERO PROFILES (no composite index � filter client-side)
// -----------------------------------------------------------------------------

export async function fetchPublicHeroProfile(uid) {
  try {
    const snap = await getDoc(doc(_db, USERS_COL, uid));
    return snap.exists() ? { uid, ...snap.data() } : null;
  } catch (e) { return null; }
}
export async function fetchUserPosts(uid) {
  try {
    // Only orderBy � no composite index needed
    const snap = await getDocs(query(collection(_db, POSTS_COL), orderBy('createdAt', 'desc'), limit(20)));\r\n    return snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(p => p.uid === uid && p.isDeleted !== true)
      .slice(0, 20);
  } catch (e) { return []; }
}
export async function fetchUserComments(uid) {
  try {
    const snap = await getDocs(query(collection(_db, 'user_comments'), orderBy('createdAt', 'desc'), limit(20)));
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(c => c.uid === uid && c.isDeleted !== true)
      .slice(0, 20);
  } catch (e) { return []; }
}

// -----------------------------------------------------------------------------
// SPIDER-COMMS � 1-on-1 DMs  (no composite index � sort client-side)
// -----------------------------------------------------------------------------

export function buildChatId(uidA, uidB) { return [uidA, uidB].sort().join('_'); }

export async function fetchUserChats(uid) {
  try {
    // No orderBy here � avoids composite index with where()
    const snap = await getDocs(query(collection(_db, CHATS_COL), where('participants', 'array-contains', uid), limit(30)));
    const chats = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    // Sort client-side by lastMessageAt desc
    chats.sort((a, b) => {
      const aT = a.lastMessageAt?.toDate ? a.lastMessageAt.toDate().getTime() : 0;
      const bT = b.lastMessageAt?.toDate ? b.lastMessageAt.toDate().getTime() : 0;
      return bT - aT;
    });
    return chats;
  } catch (e) { return []; }
}

export async function getOrCreateChat(userA, userB) {
  const chatId  = buildChatId(userA.uid, userB.uid);
  const chatRef = doc(_db, CHATS_COL, chatId);
  const snap    = await getDoc(chatRef);
  if (!snap.exists()) {
    await setDoc(chatRef, {
      chatId,
      participants: [userA.uid, userB.uid],
      participantInfo: {
        [userA.uid]: { heroAlias: userA.heroAlias || 'Hero', avatarId: userA.avatarId || 'peter' },
        [userB.uid]: { heroAlias: userB.heroAlias || 'Hero', avatarId: userB.avatarId || 'peter' },
      },
      lastMessage: '', lastMessageAt: serverTimestamp(), lastSenderUid: '',
      unread: { [userA.uid]: 0, [userB.uid]: 0 }, createdAt: serverTimestamp(),
    });
  }
  return chatId;
}

export async function sendChatMessage(chatId, { senderUid, senderAlias, senderAvatarId = 'peter', text }) {
  const trimmed = (text || '').trim();
  if (!trimmed) return null;
  const chatRef = doc(_db, CHATS_COL, chatId);
  const msgRef  = await addDoc(collection(_db, CHATS_COL, chatId, 'messages'), {
    senderUid, senderAlias, senderAvatarId, text: trimmed, isDeleted: false, createdAt: serverTimestamp(),
  });
  const chatSnap = await getDoc(chatRef);
  const chatData = chatSnap.data() || {};
  const otherUid = (chatData.participants || []).find(p => p !== senderUid);
  await updateDoc(chatRef, {
    lastMessage:   trimmed.length > 60 ? trimmed.slice(0, 57) + '...' : trimmed,
    lastMessageAt: serverTimestamp(),
    lastSenderUid: senderUid,
    ...(otherUid ? { [`unread.${otherUid}`]: increment(1), [`unread.${senderUid}`]: 0 } : {}),
  });
  return msgRef.id;
}

export function listenToChatMessages(chatId, callback) {
  const q = query(collection(_db, CHATS_COL, chatId, 'messages'), orderBy('createdAt', 'asc'), limit(100));
  return onSnapshot(q, snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(m => !m.isDeleted)));
}

export function listenToUserChats(uid, callback) {
  // No orderBy � avoids composite index requirement
  const q = query(collection(_db, CHATS_COL), where('participants', 'array-contains', uid), limit(30));
  return onSnapshot(q, snap => {
    const chats = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    chats.sort((a, b) => {
      const aT = a.lastMessageAt?.toDate ? a.lastMessageAt.toDate().getTime() : 0;
      const bT = b.lastMessageAt?.toDate ? b.lastMessageAt.toDate().getTime() : 0;
      return bT - aT;
    });
    callback(chats);
  });
}

export async function markChatRead(chatId, uid) {
  await updateDoc(doc(_db, CHATS_COL, chatId), { [`unread.${uid}`]: 0 });
}

// -----------------------------------------------------------------------------
// THE WEB-LOUNGE � Campus Live Chat
// -----------------------------------------------------------------------------

export async function sendLoungeMessage({ uid, heroAlias, avatarId = 'peter', text }) {
  const trimmed = (text || '').trim();
  if (!trimmed) return null;
  await addDoc(collection(_db, 'live_lounge', 'main', 'messages'), {
    uid, heroAlias, avatarId, text: trimmed, isDeleted: false, createdAt: serverTimestamp(),
  });
}

export function listenToLounge(callback) {
  const q = query(collection(_db, 'live_lounge', 'main', 'messages'), orderBy('createdAt', 'asc'), limit(80));
  return onSnapshot(q, snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(m => !m.isDeleted)));
}

// -----------------------------------------------------------------------------
// SPIDER-RADAR � Admin Chat Tracking
// -----------------------------------------------------------------------------

export async function fetchAllChatsAdmin() {
  const snap = await getDocs(query(collection(_db, CHATS_COL), limit(100)));
  const chats = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  chats.sort((a, b) => {
    const aT = a.lastMessageAt?.toDate ? a.lastMessageAt.toDate().getTime() : 0;
    const bT = b.lastMessageAt?.toDate ? b.lastMessageAt.toDate().getTime() : 0;
    return bT - aT;
  });
  return chats;
}
export async function fetchChatTranscriptAdmin(chatId) {
  const snap = await getDocs(query(collection(_db, CHATS_COL, chatId, 'messages'), orderBy('createdAt', 'asc')));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
export async function deleteMessageAdmin(chatId, messageId) {
  await updateDoc(doc(_db, CHATS_COL, chatId, 'messages', messageId), { isDeleted: true, deletedByAdmin: true });
}
export async function deleteLoungeMessageAdmin(messageId) {
  await updateDoc(doc(_db, 'live_lounge', 'main', 'messages', messageId), { isDeleted: true, deletedByAdmin: true });
}
export async function fetchLoungeAuditAdmin() {
  try {
    const snap = await getDocs(query(collection(_db, 'live_lounge', 'main', 'messages'), orderBy('createdAt', 'desc'), limit(200)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) { return []; }
}
export async function muteUserAdmin(uid, { chat = null, post = null } = {}) {
  const updates = {};
  if (chat !== null) updates.isChatMuted = chat;
  if (post !== null) updates.isPostMuted = post;
  await updateDoc(doc(_db, USERS_COL, uid), updates);
}

// -----------------------------------------------------------------------------
// HELPERS
// -----------------------------------------------------------------------------

async function _updateSpiderRep(uid, delta) {
  if (!uid || delta === 0) return;
  try { await updateDoc(doc(_db, USERS_COL, uid), { spiderRep: increment(delta) }); } catch (_) {}
}

export function driveThumbUrl(imageUrl) {
  if (!imageUrl) return null;
  const m = imageUrl.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (m) return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w600`;
  return imageUrl;
}

export function relativeTime(ts) {
  if (!ts) return '';
  const date = ts.toDate ? ts.toDate() : new Date(ts);
  const diff = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diff < 60)    return diff + 's ago';
  if (diff < 3600)  return Math.floor(diff / 60) + 'm ago';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
  if (diff < 604800)return Math.floor(diff / 86400) + 'd ago';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

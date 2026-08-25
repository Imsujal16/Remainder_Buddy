/**
 * community.js - Spider-Web Community (Phase 4: Full Social Upgrade)
 */

import { initializeApp, getApps }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getFirestore,
  collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc,
  query, orderBy, limit, where, startAfter,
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

export const ADMIN_EMAILS = [
  'sujal.jaiswal.24cse@bmu.edu.in',
  'jaiswalsujal51@gmail.com',
];
export function isAdminEmail(email) {
  return ADMIN_EMAILS.includes((email || '').toLowerCase().trim());
}

export const TAG_DISPLAY = {
  notice:       { icon: 'U+1F4CC', label: 'NOTICE'         },
  question:     { icon: 'U+2753',  label: 'SPIDER-SENSE'   },
  notes:        { icon: 'U+1F9EA', label: 'OSCORP NOTES'   },
  meme:         { icon: 'U+1F602', label: 'SPIDEY MEMES'   },
  tip:          { icon: 'U+1F4A1', label: 'WEB HACKS'      },
  vent:         { icon: 'U+1F5E3', label: "AUNT MAY'S"     },
  announcement: { icon: 'U+1F4E2', label: 'ANNOUNCE'       },
  studygroup:   { icon: 'U+1F465', label: 'SPIDER-SOCIETY' },
};

export const TAGS = [
  { id: 'all',          icon: 'U+1F5C2', label: 'ALL'            },
  { id: 'notice',       icon: 'U+1F4CC', label: 'NOTICE'         },
  { id: 'question',     icon: 'U+2753',  label: 'SPIDER-SENSE'   },
  { id: 'notes',        icon: 'U+1F9EA', label: 'OSCORP NOTES'   },
  { id: 'meme',         icon: 'U+1F602', label: 'SPIDEY MEMES'   },
  { id: 'tip',          icon: 'U+1F4A1', label: 'WEB HACKS'      },
  { id: 'vent',         icon: 'U+1F5E3', label: "AUNT MAY'S"     },
  { id: 'announcement', icon: 'U+1F4E2', label: 'ANNOUNCE'       },
  { id: 'studygroup',   icon: 'U+1F465', label: 'SPIDER-SOCIETY' },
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

export const HERO_AVATARS = [
  { id: 'peter',   emoji: 'U+1F577', label: 'Peter Parker'     },
  { id: 'miles',   emoji: 'U+1F578', label: 'Miles Morales'    },
  { id: 'gwen',    emoji: 'U+1F9E1', label: 'Spider-Gwen'      },
  { id: '2099',    emoji: 'U+1F535', label: 'Spider-Man 2099'  },
  { id: 'iron',    emoji: 'U+1F534', label: 'Iron Spider'      },
  { id: 'noir',    emoji: 'U+1F5A4', label: 'Spider-Man Noir'  },
  { id: 'venom',   emoji: 'U+1FA76', label: 'Venom'            },
  { id: 'scarlet', emoji: 'U+2764',  label: 'Scarlet Spider'   },
  { id: 'ghost',   emoji: 'U+1F47B', label: 'Ghost-Spider'     },
  { id: 'peni',    emoji: 'U+1F916', label: 'Peni Parker'      },
  { id: 'ham',     emoji: 'U+1F437', label: 'Spider-Ham'       },
  { id: 'india',   emoji: 'U+1F9E1', label: 'Spider-Man India' },
];

const AVATAR_EMOJI_MAP = {
  peter: 'X-spider', miles: 'X-miles', gwen: 'X-gwen', '2099': 'X-2099',
  iron: 'X-iron', noir: 'X-noir', venom: 'X-venom', scarlet: 'X-scarlet',
  ghost: 'X-ghost', peni: 'X-peni', ham: 'X-ham', india: 'X-india',
};

export function getAvatarEmoji(avatarId) {
  const map = { peter:'U+1F577', miles:'U+1F578', gwen:'U+1FA77', '2099':'U+1F535', iron:'U+1F534', noir:'U+1F5A4', venom:'U+1FA76', scarlet:'U+2764', ghost:'U+1F47B', peni:'U+1F916', ham:'U+1F437', india:'U+1F9E1' };
  return map[avatarId] || 'U+1F577';
}

export function getHeroRank(spiderRep) {
  const r = spiderRep || 0;
  if (r >= 100) return { label: 'Spider-Verse Legend', icon: 'U+1F31F' };
  if (r >= 25)  return { label: 'Web Warrior',         icon: 'U+26A1'  };
  if (r >= 5)   return { label: 'Neighborhood Hero',   icon: 'U+1F9B8' };
  return               { label: 'Rookie Web-Slinger',  icon: 'U+1F577' };
}

function hotScore(post) {
  const score = (post.thwips || 0) - (post.splats || 0);
  const ts    = post.createdAt && post.createdAt.toDate
    ? post.createdAt.toDate().getTime() / 1000
    : Date.now() / 1000;
  const sign  = score > 0 ? 1 : score < 0 ? -1 : 0;
  return Math.log10(Math.max(Math.abs(score), 1)) * sign + ts / 45000;
}

// POSTS
export async function fetchPosts({ sort = 'hot', tag = 'all', batch = 'all', lastDoc = null } = {}) {
  try {
    const fetchLimit = sort === 'hot' ? PAGE_SIZE * 3 : PAGE_SIZE;
    let constraints = [
      collection(_db, POSTS_COL),
      where('isDeleted', '==', false),
      orderBy('createdAt', 'desc'),
      limit(fetchLimit),
    ];
    let q = query(...constraints);
    if (lastDoc && sort !== 'hot') q = query(q, startAfter(lastDoc));

    const snap  = await getDocs(q);
    let   posts = snap.docs.map(d => ({ id: d.id, ...d.data() }));

    if (tag   !== 'all') posts = posts.filter(p => p.tag   === tag);
    if (batch !== 'all') posts = posts.filter(p => p.batch === batch || p.batch === 'all');

    const pinned = posts.filter(p => p.isPinned);
    let   normal = posts.filter(p => !p.isPinned);

    if (sort === 'hot')  normal.sort((a, b) => hotScore(b) - hotScore(a));
    if (sort === 'top')  normal.sort((a, b) => ((b.thwips||0)-(b.splats||0)) - ((a.thwips||0)-(a.splats||0)));

    const all = lastDoc ? normal : [...pinned, ...normal];
    return { posts: all.slice(0, PAGE_SIZE), lastDoc: snap.docs[snap.docs.length - 1] || null, hasMore: snap.docs.length === fetchLimit };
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
  if (data.uid && uid !== data.uid) _updateSpiderRep(data.uid, td - sd).catch(() => {});
  return { thwips: (data.thwips||0)+td, splats: (data.splats||0)+sd, score: (data.thwips||0)+td-((data.splats||0)+sd), thwipped: direction==='up'&&!alreadyUp, splatted: direction==='down'&&!alreadyDn };
}

export async function deletePost(postId) {
  await updateDoc(doc(_db, POSTS_COL, postId), { isDeleted: true });
}

// COMMENTS
export async function fetchComments(postId) {
  try {
    const q    = query(collection(_db, POSTS_COL, postId, 'comments'), orderBy('createdAt', 'asc'));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(c => !c.isDeleted);
  } catch (e) { return []; }
}

export async function addComment(postId, { uid, heroAlias, avatarId = 'peter', body, parentId = null, replyToAlias = null }) {
  const payload = {
    uid, heroAlias: heroAlias || 'Anonymous Hero', avatarId: avatarId || 'peter',
    body: body.trim(), parentId: parentId || null, replyToAlias: replyToAlias || null,
    thwips: 0, splats: 0, thwippedBy: [], splattedBy: [], isDeleted: false, createdAt: serverTimestamp(),
  };
  const commentRef = await addDoc(collection(_db, POSTS_COL, postId, 'comments'), payload);
  await updateDoc(doc(_db, POSTS_COL, postId), { commentCount: increment(1) });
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
  if (data.uid && uid !== data.uid) _updateSpiderRep(data.uid, td - sd).catch(() => {});
  return { thwips: (data.thwips||0)+td, splats: (data.splats||0)+sd, thwipped: direction==='up'&&!alreadyUp, splatted: direction==='down'&&!alreadyDn };
}

export async function deleteComment(postId, commentId) {
  await updateDoc(doc(_db, POSTS_COL, postId, 'comments', commentId), { isDeleted: true });
  await updateDoc(doc(_db, POSTS_COL, postId), { commentCount: increment(-1) });
}

// ADMIN
export async function pinPost(postId, isPinned)   { await updateDoc(doc(_db, POSTS_COL, postId), { isPinned }); }
export async function lockPost(postId, isLocked)  { await updateDoc(doc(_db, POSTS_COL, postId), { isLocked }); }
export async function adminDeletePost(postId)     { await updateDoc(doc(_db, POSTS_COL, postId), { isDeleted: true, deletedByAdmin: true, deletedAt: serverTimestamp() }); }
export async function adminDeleteComment(postId, commentId) {
  await updateDoc(doc(_db, POSTS_COL, postId, 'comments', commentId), { isDeleted: true, deletedByAdmin: true });
  await updateDoc(doc(_db, POSTS_COL, postId), { commentCount: increment(-1) });
}

// REPORTS
export async function reportContent({ reporterUid, targetType, targetId, postId = null, reason, targetAlias = '' }) {
  await addDoc(collection(_db, REPORTS_COL), { reporterUid, targetType, targetId, postId, targetAlias, reason, status: 'pending', createdAt: serverTimestamp() });
}
export async function fetchReports() {
  const snap = await getDocs(query(collection(_db, REPORTS_COL), where('status', '==', 'pending'), orderBy('createdAt', 'desc'), limit(50)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
export async function resolveReport(reportId, status = 'resolved') {
  await updateDoc(doc(_db, REPORTS_COL, reportId), { status, resolvedAt: serverTimestamp() });
}

// MOD APPLICATIONS
export async function submitModApplication({ uid, heroAlias, email, reason }) {
  await setDoc(doc(_db, MOD_APPS_COL, uid), { uid, heroAlias, email, reason: reason.trim(), status: 'pending', createdAt: serverTimestamp() });
}
export async function fetchModApplications() {
  const snap = await getDocs(query(collection(_db, MOD_APPS_COL), where('status', '==', 'pending'), orderBy('createdAt', 'desc')));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
export async function respondModApplication(uid, status) {
  await updateDoc(doc(_db, MOD_APPS_COL, uid), { status, respondedAt: serverTimestamp() });
}

// HERO PROFILES
export async function fetchPublicHeroProfile(uid) {
  try {
    const snap = await getDoc(doc(_db, USERS_COL, uid));
    return snap.exists() ? { uid, ...snap.data() } : null;
  } catch (e) { return null; }
}
export async function fetchUserPosts(uid) {
  try {
    const snap = await getDocs(query(collection(_db, POSTS_COL), where('uid', '==', uid), where('isDeleted', '==', false), orderBy('createdAt', 'desc'), limit(20)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) { return []; }
}
export async function fetchUserComments(uid) {
  try {
    const snap = await getDocs(query(collection(_db, 'user_comments'), where('uid', '==', uid), where('isDeleted', '==', false), orderBy('createdAt', 'desc'), limit(20)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) { return []; }
}

// SPIDER-COMMS
export function buildChatId(uidA, uidB) { return [uidA, uidB].sort().join('_'); }

export async function fetchUserChats(uid) {
  try {
    const snap = await getDocs(query(collection(_db, CHATS_COL), where('participants', 'array-contains', uid), orderBy('lastMessageAt', 'desc'), limit(30)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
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
    senderUid, senderAlias, senderAvatarId, text: trimmed, reactions: {}, isDeleted: false, createdAt: serverTimestamp(),
  });
  const chatSnap = await getDoc(chatRef);
  const chatData = chatSnap.data() || {};
  const otherUid = (chatData.participants || []).find(p => p !== senderUid);
  await updateDoc(chatRef, {
    lastMessage:   trimmed.length > 80 ? trimmed.slice(0, 77) + '...' : trimmed,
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
  const q = query(collection(_db, CHATS_COL), where('participants', 'array-contains', uid), orderBy('lastMessageAt', 'desc'), limit(30));
  return onSnapshot(q, snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
}

export async function markChatRead(chatId, uid) {
  await updateDoc(doc(_db, CHATS_COL, chatId), { [`unread.${uid}`]: 0 });
}

// WEB-LOUNGE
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

// SPIDER-RADAR (Admin)
export async function fetchAllChatsAdmin() {
  const snap = await getDocs(query(collection(_db, CHATS_COL), orderBy('lastMessageAt', 'desc'), limit(100)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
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
  const snap = await getDocs(query(collection(_db, 'live_lounge', 'main', 'messages'), orderBy('createdAt', 'desc'), limit(200)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
export async function muteUserAdmin(uid, { chat = null, post = null } = {}) {
  const updates = {};
  if (chat !== null) updates.isChatMuted = chat;
  if (post !== null) updates.isPostMuted = post;
  await updateDoc(doc(_db, USERS_COL, uid), updates);
}

// HELPERS
async function _updateSpiderRep(uid, delta) {
  if (!uid || delta === 0) return;
  await updateDoc(doc(_db, USERS_COL, uid), { spiderRep: increment(delta) });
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
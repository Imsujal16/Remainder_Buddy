/**
 * community.js — Spider-Web Community Feed (Phase 3)
 *
 * Firestore collection: posts/{postId}
 *                       posts/{postId}/comments/{commentId}
 *
 * Read:   public (no auth required)
 * Write:  @bmu.edu.in authenticated users only
 */

import { initializeApp, getApps }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getFirestore,
  collection, doc,
  addDoc, getDoc, getDocs, updateDoc, deleteDoc,
  query, orderBy, limit, startAfter,
  arrayUnion, arrayRemove,
  serverTimestamp, increment,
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
const PAGE_SIZE    = 15;

// ── Tag config (exported for UI) ─────────────────────────────────────────────
export const TAGS = [
  { id: 'all',          icon: '🗂️', label: 'ALL'          },
  { id: 'notice',       icon: '📌', label: 'NOTICE'       },
  { id: 'question',     icon: '❓', label: 'QUESTION'      },
  { id: 'notes',        icon: '📝', label: 'NOTES'        },
  { id: 'meme',         icon: '😂', label: 'MEME'         },
  { id: 'tip',          icon: '💡', label: 'TIP'          },
  { id: 'announcement', icon: '📢', label: 'ANNOUNCE'     },
];

// ── Tag colors ────────────────────────────────────────────────────────────────
export const TAG_COLORS = {
  notice:       { bg: '#1565C0', text: '#fff' },
  question:     { bg: '#E65100', text: '#fff' },
  notes:        { bg: '#2E7D32', text: '#fff' },
  meme:         { bg: '#F5E642', text: '#111' },
  tip:          { bg: '#6A1B9A', text: '#fff' },
  announcement: { bg: '#B52A1D', text: '#fff' },
};

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC API — Posts
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fetch a page of posts, newest first.
 * @param {{ tag?: string, batch?: string, lastDoc?: DocumentSnapshot }} opts
 * @returns {{ posts: Array, lastDoc: DocumentSnapshot|null }}
 */
export async function fetchPosts({ tag = 'all', batch = 'all', lastDoc = null } = {}) {
  try {
    let q = query(
      collection(_db, POSTS_COL),
      orderBy('createdAt', 'desc'),
      limit(PAGE_SIZE)
    );
    if (lastDoc) q = query(q, startAfter(lastDoc));

    const snap  = await getDocs(q);
    let   posts = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(p => !p.isDeleted);

    // Client-side filter (avoids composite indexes for now)
    if (tag   !== 'all') posts = posts.filter(p => p.tag   === tag);
    if (batch !== 'all') posts = posts.filter(p => p.batch === batch || p.batch === 'all');

    return {
      posts,
      lastDoc: snap.docs[snap.docs.length - 1] || null,
      hasMore: snap.docs.length === PAGE_SIZE,
    };
  } catch (e) {
    console.error('[COMMUNITY] fetchPosts error:', e);
    return { posts: [], lastDoc: null, hasMore: false };
  }
}

/**
 * Create a new post.
 * @param {{ uid, heroAlias, batch, tag, title, body, imageUrl? }} data
 * @returns {string} post ID
 */
export async function createPost({ uid, heroAlias, batch, tag, title, body, imageUrl = '' }) {
  const ref = await addDoc(collection(_db, POSTS_COL), {
    uid,
    heroAlias:    heroAlias || 'Anonymous Hero',
    batch:        batch     || 'all',
    tag:          tag       || 'question',
    title:        title.trim(),
    body:         body.trim(),
    imageUrl:     imageUrl.trim(),
    upvotes:      0,
    upvotedBy:    [],
    commentCount: 0,
    isDeleted:    false,
    createdAt:    serverTimestamp(),
  });

  // ── Fan-out push notification to all other users (fire-and-forget) ─────────
  // We don't await this so the post submission never feels slow.
  // The server excludes the poster's own FCM token from the send list.
  try {
    const posterToken = localStorage.getItem('fcm_token') || '';
    fetch('/api/notify-post', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        title:        title.trim(),
        heroAlias:    heroAlias || 'Anonymous Hero',
        tag:          tag       || 'question',
        postId:       ref.id,
        posterToken,
      }),
    }).catch(err => console.warn('[COMMUNITY] notify-post fire-and-forget failed:', err));
  } catch (_) { /* non-fatal */ }

  return ref.id;
}

/**
 * Toggle upvote on a post. Prevents double-voting.
 * @param {string} postId
 * @param {string} uid
 * @returns {{ upvotes: number, upvoted: boolean }}
 */
export async function toggleUpvote(postId, uid) {
  const ref  = doc(_db, POSTS_COL, postId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;

  const data    = snap.data();
  const already = (data.upvotedBy || []).includes(uid);

  await updateDoc(ref, {
    upvotes:   increment(already ? -1 : 1),
    upvotedBy: already ? arrayRemove(uid) : arrayUnion(uid),
  });

  return { upvotes: data.upvotes + (already ? -1 : 1), upvoted: !already };
}

/**
 * Soft-delete a post (only the author).
 */
export async function deletePost(postId) {
  await updateDoc(doc(_db, POSTS_COL, postId), { isDeleted: true });
}

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC API — Comments
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fetch all comments for a post, oldest first.
 */
export async function fetchComments(postId) {
  try {
    const q    = query(
      collection(_db, POSTS_COL, postId, 'comments'),
      orderBy('createdAt', 'asc')
    );
    const snap = await getDocs(q);
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(c => !c.isDeleted);
  } catch (e) {
    console.error('[COMMUNITY] fetchComments error:', e);
    return [];
  }
}

/**
 * Add a comment to a post.
 */
export async function addComment(postId, { uid, heroAlias, body }) {
  const commentRef = await addDoc(
    collection(_db, POSTS_COL, postId, 'comments'),
    {
      uid,
      heroAlias: heroAlias || 'Anonymous Hero',
      body:      body.trim(),
      isDeleted: false,
      createdAt: serverTimestamp(),
    }
  );
  // Increment comment count on parent post
  await updateDoc(doc(_db, POSTS_COL, postId), {
    commentCount: increment(1),
  });
  return commentRef.id;
}

/**
 * Delete own comment.
 */
export async function deleteComment(postId, commentId) {
  await updateDoc(
    doc(_db, POSTS_COL, postId, 'comments', commentId),
    { isDeleted: true }
  );
  await updateDoc(doc(_db, POSTS_COL, postId), {
    commentCount: increment(-1),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/** Return a renderable image URL from any public image link or Google Drive share link */
export function driveThumbUrl(imageUrl) {
  if (!imageUrl) return null;
  // Google Drive share link → convert to thumbnail
  const m = imageUrl.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (m) return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w600`;
  // Any other URL — use as-is
  return imageUrl;
}

/** Format relative time: "2m ago", "3h ago", "Jul 5" */
export function relativeTime(ts) {
  if (!ts) return '';
  const date  = ts.toDate ? ts.toDate() : new Date(ts);
  const diff  = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diff < 60)   return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400)return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800)return `${Math.floor(diff / 86400)}d ago`;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

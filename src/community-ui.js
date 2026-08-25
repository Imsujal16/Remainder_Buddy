/**
 * community-ui.js - Spider-Web Community Feed UI (Phase 4: Full Social Upgrade)
 *
 * Renders: Feed, Post Cards, Compose Modal, Comment Sheet,
 *          Spider-Comms (DMs + Web-Lounge), Public Hero Dossier,
 *          Admin HQ (Spider-Radar, Alerts, Mod Applications)
 */

import {
  fetchPosts, createPost, toggleVote, deletePost,
  fetchComments, addComment, deleteComment, toggleCommentVote,
  pinPost, lockPost, adminDeletePost, adminDeleteComment,
  reportContent, fetchReports, resolveReport,
  fetchModApplications, respondModApplication,
  fetchPublicHeroProfile, fetchUserPosts, fetchUserComments,
  getOrCreateChat, sendChatMessage, listenToChatMessages, listenToUserChats,
  sendLoungeMessage, listenToLounge, markChatRead, fetchUserChats,
  fetchAllChatsAdmin, fetchChatTranscriptAdmin, deleteMessageAdmin,
  fetchLoungeAuditAdmin, deleteLoungeMessageAdmin, muteUserAdmin,
  buildChatId,
  TAGS, TAG_DISPLAY, TAG_COLORS, HERO_AVATARS, getAvatarEmoji, getHeroRank,
  driveThumbUrl, relativeTime, isAdminEmail,
} from './community.js';
import { getCurrentUser, getCurrentProfile, isSignedIn, isAdmin } from './auth.js';
import { renderToast } from './notifications.js';

// Module state
let _feedState = {
  sort: 'hot',
  tag: 'all',
  batch: 'all',
  posts: [],
  lastDoc: null,
  hasMore: true,
  loading: false,
  searchQuery: '',
};
let _chatUnsubMap = {};
let _loungeUnsub  = null;
let _chatListUnsub = null;

// ─────────────────────────────────────────────────────────────────────────────
// TAG EMOJI DISPLAY MAP (actual emoji chars)
// ─────────────────────────────────────────────────────────────────────────────
const TAG_ICON = {
  all:          '🗂️',
  notice:       '📌',
  question:     '❓',
  notes:        '🧪',
  meme:         '😂',
  tip:          '💡',
  vent:         '🗣️',
  announcement: '📢',
  studygroup:   '👥',
};
const TAG_LABEL = {
  all:          'ALL',
  notice:       'NOTICE',
  question:     'SPIDER-SENSE',
  notes:        'OSCORP NOTES',
  meme:         'SPIDEY MEMES',
  tip:          'WEB HACKS',
  vent:         "AUNT MAY'S",
  announcement: 'ANNOUNCE',
  studygroup:   'SPIDER-SOCIETY',
};
const AVATAR_EMOJI = {
  peter: '🕷️', miles: '🕸️', gwen: '🩷',  '2099': '🔵',
  iron: '🔴',  noir: '🖤',  venom: '🩶', scarlet: '❤️',
  ghost: '👻', peni: '🤖',  ham: '🐷',   india: '🧡',
};
function avatarEmoji(id) { return AVATAR_EMOJI[id] || '🕷️'; }

// ─────────────────────────────────────────────────────────────────────────────
// MAIN ENTRY: Mount the community feed
// ─────────────────────────────────────────────────────────────────────────────

export async function mountCommunityFeed(container) {
  _feedState = { sort: 'hot', tag: 'all', batch: 'all', posts: [], lastDoc: null, hasMore: true, loading: false, searchQuery: '' };
  container.innerHTML = renderFeedShell();
  wireFeedEvents(container);
  await loadPosts(container, true);
  // Start real-time unread badge for COMMS button
  _startChatBadgeWatcher(container);
}

function _startChatBadgeWatcher(container) {
  const user = getCurrentUser();
  if (!user) return;
  if (_chatListUnsub) { _chatListUnsub(); _chatListUnsub = null; }
  _chatListUnsub = listenToUserChats(user.uid, (chats) => {
    const totalUnread = chats.reduce((sum, c) => sum + ((c.unread || {})[user.uid] || 0), 0);
    const badge = container.querySelector('#comm-unread-badge');
    if (badge) {
      badge.textContent = totalUnread > 0 ? String(Math.min(totalUnread, 99)) : '';
      badge.style.display = totalUnread > 0 ? 'flex' : 'none';
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// SHELL HTML
// ─────────────────────────────────────────────────────────────────────────────

function renderFeedShell() {
  const user    = getCurrentUser();
  const isAdm   = isAdmin(user);
  const sortBtns = [
    { id: 'hot',  label: '🔥 BUZZING' },
    { id: 'new',  label: '✨ FRESH'   },
    { id: 'top',  label: '🏆 LEGENDARY'},
  ].map(s => `
    <button class="comm-sort-btn ${s.id === _feedState.sort ? 'active' : ''}" data-sort="${s.id}" style="
      font-family:'Bangers',cursive;font-size:0.7rem;letter-spacing:0.08em;
      padding:6px 10px;border:2px solid var(--ink);border-radius:4px;cursor:pointer;white-space:nowrap;
      background:${s.id === _feedState.sort ? 'var(--ink)' : 'var(--paper)'};
      color:${s.id === _feedState.sort ? 'var(--yellow)' : 'var(--ink)'};
      box-shadow:2px 2px 0 var(--ink);transition:transform 0.1s,box-shadow 0.1s;
    ">${s.label}</button>
  `).join('');

  const tagPills = Object.entries(TAG_ICON).map(([id, icon]) => `
    <button class="comm-tag-btn ${id === _feedState.tag ? 'active' : ''}" data-tag="${id}" style="
      font-family:'Bangers',cursive;font-size:0.62rem;letter-spacing:0.06em;
      padding:5px 8px;border:2px solid var(--ink);border-radius:4px;
      cursor:pointer;white-space:nowrap;
      background:${id === _feedState.tag ? 'var(--ink)' : 'var(--white)'};
      color:${id === _feedState.tag ? 'var(--white)' : 'var(--ink)'};
      box-shadow:2px 2px 0 var(--ink);
    ">${icon} ${TAG_LABEL[id]}</button>
  `).join('');

  return `
    <div id="community-wrap" style="display:flex;flex-direction:column;min-height:100%;position:relative;">

      <!-- Header -->
      <div class="panel panel-paper" style="padding:12px 14px 10px;border-bottom:var(--border-thick);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <div>
            <div class="font-bangers" style="font-size:1.35rem;letter-spacing:0.06em;color:var(--ink);line-height:1;">🕸️ SPIDER-WEB</div>
            <div class="font-comic" style="font-size:0.68rem;color:var(--ink-mid);font-weight:700;">BMU College Community</div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            ${isAdm ? `
              <button id="comm-admin-btn" style="
                font-family:'Bangers',cursive;font-size:0.78rem;letter-spacing:0.06em;
                background:var(--yellow);color:var(--ink);
                border:2px solid var(--ink);border-radius:5px;
                padding:6px 10px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);">
                👑 ADMIN HQ
              </button>` : ''}
            <button id="comm-comms-btn" style="
              font-family:'Bangers',cursive;font-size:0.78rem;letter-spacing:0.06em;
              background:var(--blue-mid);color:#fff;
              border:2px solid var(--ink);border-radius:5px;
              padding:6px 10px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);position:relative;">
              💬 COMMS
              <span id="comm-unread-badge" style="
                position:absolute;top:-6px;right:-6px;
                background:var(--red);color:#fff;
                font-family:'Bangers',cursive;font-size:0.55rem;
                border-radius:50%;width:18px;height:18px;
                display:none;align-items:center;justify-content:center;
                border:2px solid var(--ink);">0</span>
            </button>
            <button id="comm-compose-btn" style="
              font-family:'Bangers',cursive;font-size:0.9rem;letter-spacing:0.06em;
              background:var(--red);color:var(--white);
              border:3px solid var(--ink);border-radius:6px;
              padding:7px 12px;cursor:pointer;
              box-shadow:3px 3px 0 var(--ink);">✏️ DISPATCH</button>
          </div>
        </div>

        <!-- Sort tabs -->
        <div style="display:flex;gap:5px;margin-bottom:8px;">
          ${sortBtns}
        </div>

        <!-- Tag pills -->
        <div style="display:flex;gap:5px;overflow-x:auto;padding-bottom:3px;scrollbar-width:none;margin-bottom:8px;">
          ${tagPills}
        </div>

        <!-- Search -->
        <input id="comm-search" type="text" placeholder="🔍 Search the Spider-Web..."
          value="${escHtml(_feedState.searchQuery)}"
          style="
            width:100%;padding:7px 10px;
            border:2px solid var(--ink);border-radius:5px;
            font-family:'Comic Neue',cursive;font-weight:700;font-size:0.82rem;
            box-shadow:2px 2px 0 var(--ink);box-sizing:border-box;outline:none;
          ">
      </div>

      <!-- Feed list -->
      <div id="comm-feed-list" style="display:flex;flex-direction:column;gap:var(--panel-gap);padding:var(--panel-gap);background:var(--ink);">
        <div style="text-align:center;padding:32px;background:var(--paper);">
          <div class="font-bangers" style="font-size:1.1rem;letter-spacing:0.06em;color:var(--ink-mid);">⏳ SPINNING THE WEB…</div>
        </div>
      </div>

      <!-- Load more -->
      <div id="comm-load-more-wrap" style="padding:10px;background:var(--ink);display:none;">
        <button id="comm-load-more" style="
          width:100%;padding:11px;
          font-family:'Bangers',cursive;font-size:1rem;letter-spacing:0.08em;
          background:var(--paper);color:var(--ink);
          border:3px solid var(--ink);border-radius:6px;
          box-shadow:3px 3px 0 var(--ink);cursor:pointer;">⬇️ LOAD MORE DISPATCHES</button>
      </div>

    </div>
  `;
}

// ─────────────────────────────────────────────────────────────────────────────
// POST CARD
// ─────────────────────────────────────────────────────────────────────────────

function renderPostCard(post, currentUid, currentUserEmail) {
  const tagColor   = TAG_COLORS[post.tag] || { bg: '#111', text: '#fff' };
  const tagIcon    = TAG_ICON[post.tag]   || '📌';
  const tagLbl     = TAG_LABEL[post.tag]  || post.tag.toUpperCase();
  const thwipped   = currentUid && (post.thwippedBy || []).includes(currentUid);
  const splatted   = currentUid && (post.splattedBy || []).includes(currentUid);
  const thumb      = driveThumbUrl(post.imageUrl);
  const isOwn      = currentUid && post.uid === currentUid;
  const isAdm      = isAdmin({ email: currentUserEmail });
  const score      = (post.thwips || 0) - (post.splats || 0);
  const scoreColor = score > 0 ? 'var(--blue-mid)' : score < 0 ? 'var(--red)' : 'var(--ink-mid)';
  const ava        = avatarEmoji(post.avatarId);
  const isPostAdm  = isAdminEmail(post.email || '') || (post.heroAlias || '').toLowerCase().includes('peter') && isAdminEmail(post.email || '');

  const pinnedBanner = post.isPinned ? `
    <div style="background:var(--yellow);border-bottom:2px solid var(--ink);padding:4px 10px;font-family:'Bangers',cursive;font-size:0.68rem;letter-spacing:0.1em;color:var(--ink);">
      📌 PINNED BY ADMIN HQ
    </div>` : '';
  const lockedBanner = post.isLocked ? `
    <div style="background:#e0e0e0;border-bottom:2px solid var(--ink);padding:4px 10px;font-family:'Bangers',cursive;font-size:0.68rem;letter-spacing:0.1em;color:var(--ink-mid);">
      🔒 THREAD LOCKED
    </div>` : '';

  const bodyText  = post.body || '';
  const bodyShort = bodyText.length > 280
    ? escHtml(bodyText.slice(0, 280)) + `<span class="comm-read-more" data-post-id="${post.id}" style="color:var(--blue-mid);cursor:pointer;font-weight:700;"> …read more</span>`
    : escHtml(bodyText);

  return `
    <div class="comm-post-card panel panel-paper" data-post-id="${post.id}"
         style="padding:0;position:relative;overflow:hidden;${post.isPinned ? 'border-color:var(--yellow);border-width:3px;' : ''}">
      ${pinnedBanner}
      ${lockedBanner}

      <div style="padding:12px 14px;position:relative;">
        <!-- Top row: avatar + alias + batch + tag + time -->
        <div style="display:flex;align-items:center;gap:5px;margin-bottom:8px;flex-wrap:wrap;">
          <span class="comm-hero-link" data-uid="${post.uid}" style="font-size:1.1rem;cursor:pointer;" title="View Hero Dossier">${ava}</span>
          <span class="comm-hero-link font-bangers" data-uid="${post.uid}" style="font-size:0.82rem;letter-spacing:0.04em;color:var(--ink);cursor:pointer;">${escHtml(post.heroAlias || 'Hero')}</span>
          ${isPostAdm ? `<span style="font-family:'Bangers',cursive;font-size:0.52rem;background:var(--yellow);color:var(--ink);padding:1px 5px;border:1px solid var(--ink);border-radius:3px;">👑 PETER-ADMIN</span>` : ''}
          ${post.batch && post.batch !== 'all' ? `<span style="font-family:'Bangers',cursive;font-size:0.5rem;letter-spacing:0.1em;background:var(--blue-mid);color:#fff;padding:2px 5px;border:1.5px solid var(--ink);border-radius:3px;">BATCH ${post.batch}</span>` : ''}
          <span style="font-family:'Bangers',cursive;font-size:0.5rem;letter-spacing:0.1em;background:${tagColor.bg};color:${tagColor.text};padding:2px 5px;border:1.5px solid var(--ink);border-radius:3px;">${tagIcon} ${tagLbl}</span>
          <span class="font-comic" style="font-size:0.62rem;color:var(--ink-mid);font-weight:700;margin-left:auto;">${relativeTime(post.createdAt)}</span>
          ${isOwn || isAdm ? `<button class="comm-delete-post" data-post-id="${post.id}" title="Delete" style="background:none;border:none;cursor:pointer;font-size:0.85rem;opacity:0.5;padding:2px;">🗑️</button>` : ''}
          ${isAdm ? `
            <button class="comm-pin-post" data-post-id="${post.id}" data-pinned="${post.isPinned}" title="${post.isPinned ? 'Unpin' : 'Pin'}" style="background:none;border:none;cursor:pointer;font-size:0.85rem;opacity:0.65;padding:2px;">${post.isPinned ? '📌' : '📍'}</button>
            <button class="comm-lock-post" data-post-id="${post.id}" data-locked="${post.isLocked}" title="${post.isLocked ? 'Unlock' : 'Lock'}" style="background:none;border:none;cursor:pointer;font-size:0.85rem;opacity:0.65;padding:2px;">${post.isLocked ? '🔓' : '🔒'}</button>
          ` : ''}
        </div>

        <!-- Title -->
        <div class="font-bangers" style="font-size:1.05rem;letter-spacing:0.04em;color:var(--ink);line-height:1.2;margin-bottom:6px;">${escHtml(post.title)}</div>

        <!-- Body -->
        ${bodyText ? `<div class="font-comic" style="font-size:0.8rem;font-weight:700;color:var(--ink-mid);line-height:1.55;margin-bottom:10px;white-space:pre-line;">${bodyShort}</div>` : ''}

        <!-- Image -->
        ${thumb ? `<div style="margin-bottom:10px;border:2px solid var(--ink);border-radius:4px;overflow:hidden;max-height:200px;"><img src="${thumb}" alt="Post image" style="width:100%;object-fit:cover;display:block;" loading="lazy" onerror="this.parentElement.style.display='none'"></div>` : ''}

        <!-- Actions -->
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <!-- THWIP -->
          <button class="comm-thwip-btn" data-post-id="${post.id}" style="
            display:flex;align-items:center;gap:4px;
            font-family:'Bangers',cursive;font-size:0.85rem;letter-spacing:0.05em;
            padding:5px 9px;
            background:${thwipped ? 'var(--red)' : 'var(--white)'};
            color:${thwipped ? '#fff' : 'var(--ink)'};
            border:2px solid var(--ink);border-radius:4px;
            box-shadow:2px 2px 0 var(--ink);cursor:pointer;">
            🕸️ THWIP ${post.thwips || 0}
          </button>

          <!-- Score -->
          <span class="font-bangers" style="font-size:0.88rem;letter-spacing:0.06em;color:${scoreColor};min-width:28px;text-align:center;">${score > 0 ? '+' : ''}${score}</span>

          <!-- SPLAT -->
          <button class="comm-splat-btn" data-post-id="${post.id}" style="
            display:flex;align-items:center;gap:4px;
            font-family:'Bangers',cursive;font-size:0.85rem;letter-spacing:0.05em;
            padding:5px 9px;
            background:${splatted ? 'var(--ink)' : 'var(--white)'};
            color:${splatted ? 'var(--yellow)' : 'var(--ink)'};
            border:2px solid var(--ink);border-radius:4px;
            box-shadow:2px 2px 0 var(--ink);cursor:pointer;">
            💥 SPLAT ${post.splats || 0}
          </button>

          <!-- Comments -->
          <button class="comm-comment-btn" data-post-id="${post.id}" style="
            display:flex;align-items:center;gap:4px;
            font-family:'Bangers',cursive;font-size:0.85rem;letter-spacing:0.05em;
            padding:5px 9px;
            background:var(--white);color:var(--ink);
            border:2px solid var(--ink);border-radius:4px;
            box-shadow:2px 2px 0 var(--ink);cursor:pointer;">
            💬 ${post.commentCount || 0}
          </button>

          <!-- Report (small) -->
          <button class="comm-report-btn" data-post-id="${post.id}" data-target-type="post" data-target-alias="${escHtml(post.heroAlias || '')}" style="
            background:none;border:none;cursor:pointer;
            font-size:0.78rem;color:var(--ink-mid);opacity:0.5;padding:4px;" title="Spider-Sense Tingle (Report)">🚨</button>
        </div>
      </div>
    </div>
  `;
}
// ─────────────────────────────────────────────────────────────────────────────
// LOAD POSTS
// ─────────────────────────────────────────────────────────────────────────────

async function loadPosts(container, reset = false) {
  if (_feedState.loading) return;
  _feedState.loading = true;
  if (reset) { _feedState.posts = []; _feedState.lastDoc = null; _feedState.hasMore = true; }

  try {
    const { posts, lastDoc, hasMore } = await fetchPosts({
      sort:    _feedState.sort,
      tag:     _feedState.tag,
      batch:   _feedState.batch,
      lastDoc: reset ? null : _feedState.lastDoc,
    });

    _feedState.posts = reset ? posts : [..._feedState.posts, ...posts];
    _feedState.lastDoc = lastDoc;
    _feedState.hasMore = hasMore;

    renderFeedList(container);
  } catch (e) {
    console.error('[SPIDER-WEB] loadPosts error:', e);
  } finally {
    _feedState.loading = false;
  }
}

function renderFeedList(container) {
  const user    = getCurrentUser();
  const uid     = user?.uid || null;
  const email   = user?.email || '';
  const list    = container.querySelector('#comm-feed-list');
  const moreWrap = container.querySelector('#comm-load-more-wrap');
  if (!list) return;

  let posts = _feedState.posts;

  // Client-side search
  const q = (_feedState.searchQuery || '').toLowerCase().trim();
  if (q) {
    posts = posts.filter(p =>
      (p.title || '').toLowerCase().includes(q) ||
      (p.body  || '').toLowerCase().includes(q) ||
      (p.heroAlias || '').toLowerCase().includes(q)
    );
  }

  if (posts.length === 0) {
    list.innerHTML = `
      <div class="panel panel-paper" style="text-align:center;padding:32px;">
        <div style="font-size:2rem;margin-bottom:8px;">🕸️</div>
        <div class="font-bangers" style="font-size:1.1rem;letter-spacing:0.06em;color:var(--ink-mid);">${q ? 'NO RESULTS FOUND' : 'NO DISPATCHES YET'}</div>
        <div class="font-comic" style="font-size:0.78rem;color:var(--ink-mid);margin-top:4px;">${q ? 'Try a different search term!' : 'Be the first to dispatch a message!'}</div>
      </div>`;
    if (moreWrap) moreWrap.style.display = 'none';
    return;
  }

  list.innerHTML = posts.map(p => renderPostCard(p, uid, email)).join('');
  if (moreWrap) moreWrap.style.display = _feedState.hasMore ? 'block' : 'none';
  wirePostCards(container);
}

// ─────────────────────────────────────────────────────────────────────────────
// WIRE EVENTS
// ─────────────────────────────────────────────────────────────────────────────

function wireFeedEvents(container) {
  // Sort tabs
  container.addEventListener('click', async (e) => {
    const sortBtn = e.target.closest('.comm-sort-btn');
    if (sortBtn) {
      const sort = sortBtn.dataset.sort;
      if (sort === _feedState.sort) return;
      _feedState.sort = sort;
      // Update active class
      container.querySelectorAll('.comm-sort-btn').forEach(b => {
        const active = b.dataset.sort === sort;
        b.style.background = active ? 'var(--ink)' : 'var(--paper)';
        b.style.color = active ? 'var(--yellow)' : 'var(--ink)';
      });
      await loadPosts(container, true);
      return;
    }

    const tagBtn = e.target.closest('.comm-tag-btn');
    if (tagBtn) {
      const tag = tagBtn.dataset.tag;
      if (tag === _feedState.tag) return;
      _feedState.tag = tag;
      container.querySelectorAll('.comm-tag-btn').forEach(b => {
        const active = b.dataset.tag === tag;
        b.style.background = active ? 'var(--ink)' : 'var(--white)';
        b.style.color = active ? 'var(--white)' : 'var(--ink)';
      });
      await loadPosts(container, true);
      return;
    }
  });

  // Compose button
  const composeBtn = container.querySelector('#comm-compose-btn');
  if (composeBtn) composeBtn.addEventListener('click', () => showComposeModal(container));

  // COMMS button
  const commsBtn = container.querySelector('#comm-comms-btn');
  if (commsBtn) commsBtn.addEventListener('click', () => showSpiderCommsDrawer());

  // Admin HQ button
  const adminBtn = container.querySelector('#comm-admin-btn');
  if (adminBtn) adminBtn.addEventListener('click', () => showAdminHQModal());

  // Load more button
  const loadMoreWrap = container.querySelector('#comm-load-more-wrap');
  if (loadMoreWrap) {
    loadMoreWrap.addEventListener('click', () => loadPosts(container, false));
  }

  // Search
  const searchInput = container.querySelector('#comm-search');
  let searchTimer;
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        _feedState.searchQuery = searchInput.value;
        renderFeedList(container);
      }, 300);
    });
  }
}

function wirePostCards(container) {
  const user  = getCurrentUser();
  const uid   = user?.uid || null;
  const email = user?.email || '';

  // THWIP
  container.querySelectorAll('.comm-thwip-btn').forEach(btn => {
    btn.onclick = async () => {
      if (!uid) return showSignInNudge();
      const postId = btn.dataset.postId;
      btn.disabled = true;
      try {
        const result = await toggleVote(postId, uid, 'up');
        if (result) {
          const post = _feedState.posts.find(p => p.id === postId);
          if (post) {
            post.thwips = result.thwips;
            post.splats = result.splats;
            post.thwippedBy = result.thwipped
              ? [...(post.thwippedBy || []), uid]
              : (post.thwippedBy || []).filter(u => u !== uid);
            post.splattedBy = !result.splatted && result.splatted !== undefined
              ? (post.splattedBy || []).filter(u => u !== uid)
              : post.splattedBy;
          }
          renderFeedList(container);
        }
      } catch(e) { console.error(e); btn.disabled = false; }
    };
  });

  // SPLAT
  container.querySelectorAll('.comm-splat-btn').forEach(btn => {
    btn.onclick = async () => {
      if (!uid) return showSignInNudge();
      const postId = btn.dataset.postId;
      btn.disabled = true;
      try {
        const result = await toggleVote(postId, uid, 'down');
        if (result) {
          const post = _feedState.posts.find(p => p.id === postId);
          if (post) {
            post.thwips = result.thwips;
            post.splats = result.splats;
            if (result.thwipped === false) {
              post.thwippedBy = (post.thwippedBy || []).filter(u => u !== uid);
            }
            post.splattedBy = result.splatted
              ? [...(post.splattedBy || []), uid]
              : (post.splattedBy || []).filter(u => u !== uid);
          }
          renderFeedList(container);
        }
      } catch(e) { console.error(e); btn.disabled = false; }
    };
  });

  // Comment button
  container.querySelectorAll('.comm-comment-btn').forEach(btn => {
    btn.onclick = () => {
      const post = _feedState.posts.find(p => p.id === btn.dataset.postId);
      if (post) showCommentSheet(post, container);
    };
  });

  // Delete post
  container.querySelectorAll('.comm-delete-post').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm('Purge this dispatch from the Spider-Web?')) return;
      const postId = btn.dataset.postId;
      await (isAdmin(user) ? adminDeletePost(postId) : deletePost(postId));
      _feedState.posts = _feedState.posts.filter(p => p.id !== postId);
      renderFeedList(container);
    };
  });

  // Pin post (Admin)
  container.querySelectorAll('.comm-pin-post').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const postId  = btn.dataset.postId;
      const pinned  = btn.dataset.pinned === 'true';
      await pinPost(postId, !pinned);
      const post = _feedState.posts.find(p => p.id === postId);
      if (post) post.isPinned = !pinned;
      renderFeedList(container);
    };
  });

  // Lock post (Admin)
  container.querySelectorAll('.comm-lock-post').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const postId = btn.dataset.postId;
      const locked = btn.dataset.locked === 'true';
      await lockPost(postId, !locked);
      const post = _feedState.posts.find(p => p.id === postId);
      if (post) post.isLocked = !locked;
      renderFeedList(container);
    };
  });

  // Read more
  container.querySelectorAll('.comm-read-more').forEach(span => {
    span.onclick = () => {
      const post = _feedState.posts.find(p => p.id === span.dataset.postId);
      if (post) showCommentSheet(post, container);
    };
  });

  // Hero profile link
  container.querySelectorAll('.comm-hero-link').forEach(el => {
    el.onclick = (e) => {
      e.stopPropagation();
      const uid = el.dataset.uid;
      if (uid) showPublicProfileModal(uid);
    };
  });

  // Report
  container.querySelectorAll('.comm-report-btn').forEach(btn => {
    btn.onclick = () => {
      if (!uid) return showSignInNudge();
      showReportModal({ postId: btn.dataset.postId, targetType: 'post', targetAlias: btn.dataset.targetAlias });
    };
  });
}
// ─────────────────────────────────────────────────────────────────────────────
// COMMENT SHEET (with threaded replies)
// ─────────────────────────────────────────────────────────────────────────────

async function showCommentSheet(post, feedContainer) {
  const user    = getCurrentUser();
  const uid     = user?.uid || null;
  const profile = getCurrentProfile();
  const isAdm   = isAdmin(user);

  const overlay = document.createElement('div');
  overlay.id = 'comm-comment-overlay';
  overlay.style.cssText = `
    position:fixed;inset:0;background:rgba(0,0,0,0.65);z-index:9900;
    display:flex;flex-direction:column;justify-content:flex-end;`;
  overlay.innerHTML = `
    <div id="comm-comment-sheet" style="
      background:var(--paper);border-top:4px solid var(--ink);
      border-radius:12px 12px 0 0;
      display:flex;flex-direction:column;
      max-height:88vh;height:88vh;
      box-shadow:0 -4px 20px rgba(0,0,0,0.3);">
      <div style="padding:12px 14px;border-bottom:2px solid var(--ink);display:flex;align-items:center;gap:8px;">
        <div class="font-bangers" style="font-size:1rem;letter-spacing:0.05em;flex:1;">${escHtml(post.title)}</div>
        ${post.isLocked ? '<span style="font-size:0.65rem;font-family:Bangers,cursive;background:#e0e0e0;color:var(--ink-mid);padding:2px 7px;border:1.5px solid var(--ink-mid);border-radius:3px;">🔒 LOCKED</span>' : ''}
        <button id="comm-comment-close" style="background:none;border:none;font-size:1.1rem;cursor:pointer;padding:4px;">✕</button>
      </div>
      <div id="comm-comment-list" style="flex:1;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:6px;">
        <div class="font-comic" style="text-align:center;padding:16px;color:var(--ink-mid);">Loading threads…</div>
      </div>
      ${(!post.isLocked || isAdm) && uid ? `
        <div id="comm-reply-info" style="padding:2px 12px;font-family:'Comic Neue',cursive;font-size:0.68rem;font-weight:700;color:var(--blue-mid);display:none;"></div>
        <div style="padding:8px 12px;border-top:2px solid var(--ink);display:flex;gap:6px;background:var(--paper);">
          <textarea id="comm-comment-input" placeholder="Add your Web-Line…" style="
            flex:1;padding:8px 10px;resize:none;height:52px;
            border:2px solid var(--ink);border-radius:5px;
            font-family:'Comic Neue',cursive;font-weight:700;font-size:0.8rem;
            box-shadow:2px 2px 0 var(--ink);outline:none;"></textarea>
          <button id="comm-comment-send" style="
            font-family:'Bangers',cursive;font-size:0.85rem;letter-spacing:0.06em;
            background:var(--red);color:#fff;
            border:2px solid var(--ink);border-radius:5px;
            padding:8px 12px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);">SEND</button>
        </div>
      ` : (!uid ? `<div style="padding:10px 14px;border-top:2px solid var(--ink);text-align:center;font-family:'Comic Neue',cursive;font-size:0.78rem;color:var(--ink-mid);">Sign in to join the web-thread! 🕷️</div>` : `<div style="padding:10px 14px;border-top:2px solid var(--ink);text-align:center;font-family:'Bangers',cursive;font-size:0.82rem;letter-spacing:0.05em;color:var(--ink-mid);">🔒 THREAD LOCKED BY ADMIN HQ</div>`)}
    </div>`;
  document.body.appendChild(overlay);

  // Close
  overlay.querySelector('#comm-comment-close').onclick  = () => overlay.remove();
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  // Load comments
  let replyParentId = null;
  let replyToAlias  = null;
  const listEl = overlay.querySelector('#comm-comment-list');
  const replyInfo = overlay.querySelector('#comm-reply-info');

  async function refreshComments() {
    const comments = await fetchComments(post.id);
    renderCommentList(listEl, comments, post.id, uid, isAdm, (parentId, alias) => {
      replyParentId = parentId;
      replyToAlias  = alias;
      const input = overlay.querySelector('#comm-comment-input');
      if (replyInfo) { replyInfo.style.display = 'block'; replyInfo.textContent = `↩ Replying to @${alias} — tap Send`; }
      if (input) { input.placeholder = `Replying to @${alias}…`; input.focus(); }
    });
    // scroll to bottom
    listEl.scrollTop = listEl.scrollHeight;
  }

  await refreshComments();

  // Send button
  const sendBtn = overlay.querySelector('#comm-comment-send');
  const input   = overlay.querySelector('#comm-comment-input');
  if (sendBtn && input) {
    sendBtn.onclick = async () => {
      const body = input.value.trim();
      if (!body) return;
      sendBtn.disabled = true;
      sendBtn.textContent = '…';
      try {
        await addComment(post.id, {
          uid, heroAlias: profile?.heroAlias || 'Hero', avatarId: profile?.avatarId || 'peter',
          body, parentId: replyParentId, replyToAlias,
        });
        input.value = '';
        replyParentId = null;
        replyToAlias  = null;
        if (replyInfo) replyInfo.style.display = 'none';
        input.placeholder = 'Add your Web-Line…';
        // Update comment count in feed
        const feedPost = _feedState.posts.find(p => p.id === post.id);
        if (feedPost) { feedPost.commentCount = (feedPost.commentCount || 0) + 1; }
        renderFeedList(feedContainer);
        await refreshComments();
      } catch (err) {
        console.error(err);
      } finally {
        sendBtn.disabled = false;
        sendBtn.textContent = 'SEND';
      }
    };
  }
}

function renderCommentList(listEl, comments, postId, currentUid, isAdm, onReply) {
  if (comments.length === 0) {
    listEl.innerHTML = `<div class="font-comic" style="text-align:center;padding:24px;color:var(--ink-mid);">🕸️ No web-lines yet. Be the first!</div>`;
    return;
  }

  // Build tree
  const roots    = comments.filter(c => !c.parentId);
  const children = {};
  comments.filter(c => c.parentId).forEach(c => {
    if (!children[c.parentId]) children[c.parentId] = [];
    children[c.parentId].push(c);
  });

  function renderComment(c, depth = 0) {
    const isOwn  = currentUid && c.uid === currentUid;
    const ava    = avatarEmoji(c.avatarId);
    const indent = depth > 0 ? `margin-left:${Math.min(depth, 3) * 16}px;border-left:2px solid var(--ink);padding-left:8px;` : '';

    const html = `
      <div class="comm-comment-item" data-comment-id="${c.id}" style="${indent}padding:8px 0;">
        <div style="display:flex;align-items:flex-start;gap:6px;">
          <span class="comm-hero-link" data-uid="${c.uid}" style="font-size:0.9rem;cursor:pointer;flex-shrink:0;">${ava}</span>
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-bottom:3px;">
              <span class="comm-hero-link font-bangers" data-uid="${c.uid}" style="font-size:0.72rem;letter-spacing:0.04em;cursor:pointer;">${escHtml(c.heroAlias || 'Hero')}</span>
              ${c.replyToAlias ? `<span class="font-comic" style="font-size:0.6rem;color:var(--blue-mid);font-weight:700;">↩ @${escHtml(c.replyToAlias)}</span>` : ''}
              <span class="font-comic" style="font-size:0.58rem;color:var(--ink-mid);font-weight:700;">${relativeTime(c.createdAt)}</span>
              ${isOwn || isAdm ? `<button class="comm-del-comment" data-post-id="${postId}" data-comment-id="${c.id}" style="background:none;border:none;cursor:pointer;font-size:0.7rem;opacity:0.4;padding:1px;">🗑️</button>` : ''}
            </div>
            <div class="font-comic" style="font-size:0.78rem;font-weight:700;line-height:1.5;color:var(--ink);white-space:pre-line;">${escHtml(c.body)}</div>
            <div style="display:flex;gap:6px;margin-top:5px;flex-wrap:wrap;">
              <button class="comm-thwip-comment" data-post-id="${postId}" data-comment-id="${c.id}" style="
                font-family:'Bangers',cursive;font-size:0.65rem;letter-spacing:0.04em;
                background:${(c.thwippedBy||[]).includes(currentUid) ? 'var(--red)' : 'var(--white)'};
                color:${(c.thwippedBy||[]).includes(currentUid) ? '#fff' : 'var(--ink)'};
                border:1.5px solid var(--ink);border-radius:3px;padding:2px 6px;cursor:pointer;">
                🕸️ ${c.thwips || 0}
              </button>
              <button class="comm-splat-comment" data-post-id="${postId}" data-comment-id="${c.id}" style="
                font-family:'Bangers',cursive;font-size:0.65rem;letter-spacing:0.04em;
                background:${(c.splattedBy||[]).includes(currentUid) ? 'var(--ink)' : 'var(--white)'};
                color:${(c.splattedBy||[]).includes(currentUid) ? 'var(--yellow)' : 'var(--ink)'};
                border:1.5px solid var(--ink);border-radius:3px;padding:2px 6px;cursor:pointer;">
                💥 ${c.splats || 0}
              </button>
              ${currentUid ? `<button class="comm-reply-btn" data-comment-id="${c.id}" data-alias="${escHtml(c.heroAlias || 'Hero')}" style="
                font-family:'Bangers',cursive;font-size:0.65rem;letter-spacing:0.04em;
                background:none;color:var(--blue-mid);
                border:none;cursor:pointer;padding:2px 4px;">💬 Reply</button>` : ''}
            </div>
          </div>
        </div>
        ${(children[c.id] || []).map(child => renderComment(child, depth + 1)).join('')}
      </div>`;
    return html;
  }

  listEl.innerHTML = roots.map(c => renderComment(c)).join('');

  // Wire interactions
  listEl.querySelectorAll('.comm-reply-btn').forEach(btn => {
    btn.onclick = () => onReply(btn.dataset.commentId, btn.dataset.alias);
  });
  listEl.querySelectorAll('.comm-del-comment').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm('Delete this web-line?')) return;
      await (isAdm ? adminDeleteComment(btn.dataset.postId, btn.dataset.commentId) : deleteComment(btn.dataset.postId, btn.dataset.commentId));
      btn.closest('.comm-comment-item').style.opacity = '0.3';
    };
  });
  listEl.querySelectorAll('.comm-thwip-comment').forEach(btn => {
    btn.onclick = async () => {
      if (!currentUid) return;
      await toggleCommentVote(btn.dataset.postId, btn.dataset.commentId, currentUid, 'up');
      btn.style.background = 'var(--red)';
      btn.style.color = '#fff';
    };
  });
  listEl.querySelectorAll('.comm-splat-comment').forEach(btn => {
    btn.onclick = async () => {
      if (!currentUid) return;
      await toggleCommentVote(btn.dataset.postId, btn.dataset.commentId, currentUid, 'down');
      btn.style.background = 'var(--ink)';
      btn.style.color = 'var(--yellow)';
    };
  });
  listEl.querySelectorAll('.comm-hero-link').forEach(el => {
    el.onclick = (e) => { e.stopPropagation(); showPublicProfileModal(el.dataset.uid); };
  });
}
// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC HERO DOSSIER MODAL
// ─────────────────────────────────────────────────────────────────────────────

export async function showPublicProfileModal(targetUid) {
  if (!targetUid) return;
  const currentUser = getCurrentUser();
  const isAdm       = isAdmin(currentUser);
  const isSelf      = currentUser?.uid === targetUid;

  const overlay = document.createElement('div');
  overlay.id = 'comm-profile-overlay';
  overlay.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,0.65);z-index:9950;display:flex;flex-direction:column;justify-content:flex-end;`;
  overlay.innerHTML = `
    <div id="comm-profile-sheet" style="
      background:var(--paper);border-top:4px solid var(--ink);border-radius:12px 12px 0 0;
      max-height:90vh;height:90vh;display:flex;flex-direction:column;overflow:hidden;">
      <div style="padding:10px 14px;border-bottom:2px solid var(--ink);display:flex;align-items:center;">
        <div class="font-bangers" style="font-size:1rem;letter-spacing:0.06em;flex:1;">🦸 HERO DOSSIER</div>
        <button id="comm-profile-close" style="background:none;border:none;font-size:1.1rem;cursor:pointer;">✕</button>
      </div>
      <div id="comm-profile-body" style="flex:1;overflow-y:auto;padding:16px 14px;">
        <div class="font-comic" style="text-align:center;padding:32px;color:var(--ink-mid);">Loading dossier…</div>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.querySelector('#comm-profile-close').onclick = () => overlay.remove();
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  const bodyEl = overlay.querySelector('#comm-profile-body');
  try {
    const [profile, posts, comments] = await Promise.all([
      fetchPublicHeroProfile(targetUid),
      fetchUserPosts(targetUid),
      fetchUserComments(targetUid),
    ]);

    if (!profile) {
      bodyEl.innerHTML = '<div class="font-comic" style="text-align:center;padding:32px;color:var(--ink-mid);">Hero not found!</div>';
      return;
    }

    const rank      = getHeroRank(profile.spiderRep || 0);
    const ava       = avatarEmoji(profile.avatarId || 'peter');
    const joinDate  = profile.createdAt?.toDate
      ? profile.createdAt.toDate().toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
      : 'The Multiverse';
    const spiderRep = profile.spiderRep || 0;

    // Compute badges
    const badges = [];
    if (profile.createdAt) badges.push('🕷️ Founding Hero');
    if (posts.length >= 5) badges.push('⚡ Master Weaver');
    if (comments.length >= 10) badges.push('💬 Web-Line Pro');
    if (spiderRep >= 25) badges.push('🌟 Spider-Rep Legend');
    if (profile.email && profile.email.endsWith('@bmu.edu.in')) badges.push('🎓 BMU Verified');
    if (isAdminEmail(profile.email || '')) badges.push('👑 Peter-Admin');

    const isProfileAdmin = isAdminEmail(profile.email || '');
    const profileEmail   = (isAdm || isSelf) ? (profile.email || '') : '';

    bodyEl.innerHTML = `
      <div style="text-align:center;margin-bottom:16px;">
        <div style="font-size:3.5rem;margin-bottom:4px;">${ava}</div>
        <div class="font-bangers" style="font-size:1.5rem;letter-spacing:0.06em;line-height:1;">${escHtml(profile.heroAlias || 'Unknown Hero')}</div>
        ${isProfileAdmin ? `<div style="font-family:'Bangers',cursive;font-size:0.65rem;background:var(--yellow);color:var(--ink);display:inline-block;padding:2px 8px;border:2px solid var(--ink);border-radius:4px;margin:4px 0;">👑 PETER - ADMIN HQ</div>` : ''}
        <div class="font-comic" style="font-size:0.72rem;font-weight:700;color:var(--ink-mid);margin-top:4px;">
          ${profile.batch ? `Batch ${profile.batch} • ` : ''}${profile.branch || ''}
          ${profileEmail ? ` • ${profileEmail}` : ''}
        </div>
        <div class="font-comic" style="font-size:0.62rem;color:var(--ink-mid);margin-top:2px;">🕸️ Spider-Bite Day: Joined ${joinDate}</div>
        ${profile.statusText ? `<div class="font-comic" style="font-size:0.72rem;color:var(--ink-mid);margin-top:4px;font-style:italic;">"${escHtml(profile.statusText)}"</div>` : ''}

        <!-- Spider-Rep -->
        <div style="margin:14px auto;padding:10px 16px;background:var(--yellow);border:3px solid var(--ink);border-radius:8px;box-shadow:3px 3px 0 var(--ink);display:inline-block;min-width:160px;">
          <div class="font-bangers" style="font-size:1.5rem;letter-spacing:0.06em;line-height:1;">${rank.icon} ${spiderRep} REP</div>
          <div class="font-comic" style="font-size:0.7rem;font-weight:700;color:var(--ink-mid);">${rank.label}</div>
        </div>

        <!-- Badges -->
        ${badges.length > 0 ? `
          <div style="display:flex;flex-wrap:wrap;gap:5px;justify-content:center;margin-bottom:12px;">
            ${badges.map(b => `<span style="font-family:'Bangers',cursive;font-size:0.6rem;letter-spacing:0.06em;background:var(--ink);color:var(--yellow);padding:3px 8px;border-radius:4px;">${b}</span>`).join('')}
          </div>` : ''}

        <!-- Action buttons -->
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:10px;">
          ${!isSelf && currentUser ? `
            <button id="comm-send-websignal" data-uid="${targetUid}" data-alias="${escHtml(profile.heroAlias || 'Hero')}" data-avatarid="${profile.avatarId || 'peter'}" style="
              font-family:'Bangers',cursive;font-size:0.88rem;letter-spacing:0.06em;
              background:var(--blue-mid);color:#fff;
              border:2px solid var(--ink);border-radius:5px;
              padding:8px 14px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);">
              💬 Send Web-Signal
            </button>` : ''}
          ${!isSelf && currentUser && !isAdm ? `
            <button id="comm-apply-guardian" style="
              font-family:'Bangers',cursive;font-size:0.88rem;letter-spacing:0.06em;
              background:var(--paper);color:var(--ink);
              border:2px solid var(--ink);border-radius:5px;
              padding:8px 14px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);">
              🛡️ Apply: Web-Guardian
            </button>` : ''}
        </div>
      </div>

      <!-- Tabs -->
      <div style="display:flex;border-bottom:2px solid var(--ink);margin-bottom:12px;">
        ${['dispatches','replies','about'].map((t, i) => `
          <button class="comm-profile-tab" data-tab="${t}" style="
            flex:1;padding:8px;font-family:'Bangers',cursive;font-size:0.82rem;letter-spacing:0.06em;
            background:${i === 0 ? 'var(--ink)' : 'var(--paper)'};
            color:${i === 0 ? 'var(--yellow)' : 'var(--ink)'};
            border:none;border-right:${i < 2 ? '2px solid var(--ink)' : 'none'};cursor:pointer;">
            ${t === 'dispatches' ? '📜 DISPATCHES' : t === 'replies' ? '💬 REPLIES' : 'ℹ️ ABOUT'}
          </button>`).join('')}
      </div>

      <div id="comm-profile-tab-content">
        ${posts.length === 0
          ? '<div class="font-comic" style="text-align:center;padding:16px;color:var(--ink-mid);">No dispatches yet!</div>'
          : posts.map(p => `
            <div style="padding:10px;border:2px solid var(--ink);border-radius:5px;margin-bottom:8px;background:var(--white);box-shadow:2px 2px 0 var(--ink);">
              <div class="font-bangers" style="font-size:0.9rem;letter-spacing:0.04em;">${escHtml(p.title)}</div>
              <div class="font-comic" style="font-size:0.65rem;font-weight:700;color:var(--ink-mid);margin-top:3px;">🕸️ ${p.thwips||0} THWIPS • 💬 ${p.commentCount||0} WEB-LINES • ${relativeTime(p.createdAt)}</div>
            </div>`).join('')}
      </div>`;

    // Tabs
    bodyEl.querySelectorAll('.comm-profile-tab').forEach(tab => {
      tab.onclick = () => {
        bodyEl.querySelectorAll('.comm-profile-tab').forEach(t => {
          const active = t.dataset.tab === tab.dataset.tab;
          t.style.background = active ? 'var(--ink)' : 'var(--paper)';
          t.style.color = active ? 'var(--yellow)' : 'var(--ink)';
        });
        const content = bodyEl.querySelector('#comm-profile-tab-content');
        if (tab.dataset.tab === 'dispatches') {
          content.innerHTML = posts.length === 0
            ? '<div class="font-comic" style="text-align:center;padding:16px;color:var(--ink-mid);">No dispatches yet!</div>'
            : posts.map(p => `<div style="padding:10px;border:2px solid var(--ink);border-radius:5px;margin-bottom:8px;background:var(--white);box-shadow:2px 2px 0 var(--ink);"><div class="font-bangers" style="font-size:0.9rem;">${escHtml(p.title)}</div><div class="font-comic" style="font-size:0.65rem;color:var(--ink-mid);">🕸️ ${p.thwips||0} • 💬 ${p.commentCount||0} • ${relativeTime(p.createdAt)}</div></div>`).join('');
        } else if (tab.dataset.tab === 'replies') {
          content.innerHTML = comments.length === 0
            ? '<div class="font-comic" style="text-align:center;padding:16px;color:var(--ink-mid);">No web-lines yet!</div>'
            : comments.map(c => `<div style="padding:10px;border:2px solid var(--ink);border-radius:5px;margin-bottom:8px;background:var(--white);box-shadow:2px 2px 0 var(--ink);"><div class="font-comic" style="font-size:0.78rem;font-weight:700;">${escHtml((c.body||'').slice(0,100))}${c.body?.length > 100 ? '…' : ''}</div><div class="font-comic" style="font-size:0.62rem;color:var(--ink-mid);">${relativeTime(c.createdAt)}</div></div>`).join('');
        } else {
          content.innerHTML = `
            <div style="padding:10px;">
              ${profile.bio ? `<div class="font-comic" style="font-size:0.82rem;font-weight:700;line-height:1.5;margin-bottom:10px;">${escHtml(profile.bio)}</div>` : ''}
              <div class="font-comic" style="font-size:0.75rem;color:var(--ink-mid);">
                ${profile.batch ? `<div>🎓 Batch ${profile.batch} — ${profile.branch || ''}</div>` : ''}
                ${profile.statusText ? `<div>💬 "${escHtml(profile.statusText)}"</div>` : ''}
              </div>
            </div>`;
        }
      };
    });

    // Send Web-Signal
    const wsBtn = bodyEl.querySelector('#comm-send-websignal');
    if (wsBtn) {
      wsBtn.onclick = async () => {
        const currentProfile = getCurrentProfile();
        const chatId = await getOrCreateChat(
          { uid: currentUser.uid, heroAlias: currentProfile?.heroAlias || 'Hero', avatarId: currentProfile?.avatarId || 'peter' },
          { uid: wsBtn.dataset.uid, heroAlias: wsBtn.dataset.alias, avatarId: wsBtn.dataset.avatarid }
        );
        overlay.remove();
        showSpiderCommsDrawer(chatId);
      };
    }
  } catch (e) {
    console.error('[SPIDER-WEB] Hero Dossier error:', e);
    bodyEl.innerHTML = '<div class="font-comic" style="text-align:center;padding:32px;color:var(--red);">Failed to load dossier. Try again!</div>';
  }
}
// ─────────────────────────────────────────────────────────────────────────────
// SPIDER-COMMS DRAWER
// ─────────────────────────────────────────────────────────────────────────────

export function showSpiderCommsDrawer(openChatId = null) {
  const user    = getCurrentUser();
  if (!user) return showSignInNudge();
  const profile = getCurrentProfile();

  // Remove existing
  document.getElementById('comm-comms-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'comm-comms-overlay';
  overlay.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,0.65);z-index:9920;display:flex;flex-direction:column;justify-content:flex-end;`;
  overlay.innerHTML = `
    <div id="comm-comms-sheet" style="
      background:var(--paper);border-top:4px solid var(--ink);border-radius:12px 12px 0 0;
      max-height:90vh;height:90vh;display:flex;flex-direction:column;overflow:hidden;">

      <div style="padding:10px 14px;border-bottom:2px solid var(--ink);display:flex;align-items:center;">
        <div class="font-bangers" id="comm-comms-header-title" style="font-size:1rem;letter-spacing:0.06em;flex:1;">💬 SPIDER-COMMS</div>
        <button id="comm-comms-close" style="background:none;border:none;font-size:1.1rem;cursor:pointer;">✕</button>
      </div>

      <!-- Tabs -->
      <div style="display:flex;border-bottom:2px solid var(--ink);">
        <button class="comm-comms-tab active" data-tab="dms" style="flex:1;padding:8px;font-family:'Bangers',cursive;font-size:0.82rem;letter-spacing:0.06em;background:var(--ink);color:var(--yellow);border:none;border-right:2px solid var(--ink);cursor:pointer;">💬 DMs</button>
        <button class="comm-comms-tab" data-tab="lounge" style="flex:1;padding:8px;font-family:'Bangers',cursive;font-size:0.82rem;letter-spacing:0.06em;background:var(--paper);color:var(--ink);border:none;cursor:pointer;">🕸️ WEB-LOUNGE</button>
      </div>

      <!-- Tab content -->
      <div id="comm-comms-content" style="flex:1;display:flex;flex-direction:column;overflow:hidden;"></div>
    </div>`;

  document.body.appendChild(overlay);
  overlay.querySelector('#comm-comms-close').onclick = () => {
    // Cleanup listeners
    Object.values(_chatUnsubMap).forEach(fn => fn && fn());
    _chatUnsubMap = {};
    if (_loungeUnsub) { _loungeUnsub(); _loungeUnsub = null; }
    overlay.remove();
  };
  overlay.addEventListener('click', e => {
    if (e.target === overlay) {
      Object.values(_chatUnsubMap).forEach(fn => fn && fn());
      _chatUnsubMap = {};
      if (_loungeUnsub) { _loungeUnsub(); _loungeUnsub = null; }
      overlay.remove();
    }
  });

  // Tab switching
  overlay.querySelectorAll('.comm-comms-tab').forEach(tab => {
    tab.onclick = () => {
      overlay.querySelectorAll('.comm-comms-tab').forEach(t => {
        const active = t.dataset.tab === tab.dataset.tab;
        t.style.background = active ? 'var(--ink)' : 'var(--paper)';
        t.style.color = active ? 'var(--yellow)' : 'var(--ink)';
      });
      if (tab.dataset.tab === 'dms') {
        if (_loungeUnsub) { _loungeUnsub(); _loungeUnsub = null; }
        showDMsTab(overlay, user, profile);
      } else {
        showLoungeTab(overlay, user, profile);
      }
    };
  });

  // Default tab
  if (openChatId) {
    showDMsTab(overlay, user, profile, openChatId);
  } else {
    showDMsTab(overlay, user, profile);
  }
}

function showDMsTab(overlay, user, profile, autoOpenChatId = null) {
  const contentEl = overlay.querySelector('#comm-comms-content');
  contentEl.innerHTML = `
    <div style="flex:1;overflow-y:auto;padding:8px;" id="comm-dms-list">
      <div class="font-comic" style="text-align:center;padding:20px;color:var(--ink-mid);">Loading web-lines…</div>
    </div>`;

  const listEl = contentEl.querySelector('#comm-dms-list');

  fetchUserChats(user.uid).then(chats => {
    if (chats.length === 0) {
      listEl.innerHTML = `
        <div style="text-align:center;padding:32px;">
          <div style="font-size:2rem;margin-bottom:8px;">💬</div>
          <div class="font-bangers" style="font-size:0.95rem;letter-spacing:0.06em;color:var(--ink-mid);">NO WEB-SIGNALS YET</div>
          <div class="font-comic" style="font-size:0.72rem;color:var(--ink-mid);margin-top:4px;">Tap a hero's alias in any post to send them a Web-Signal!</div>
        </div>`;
      return;
    }

    listEl.innerHTML = chats.map(chat => {
      const otherUid  = (chat.participants || []).find(p => p !== user.uid);
      const otherInfo = (chat.participantInfo || {})[otherUid] || {};
      const unread    = (chat.unread || {})[user.uid] || 0;
      const ava       = avatarEmoji(otherInfo.avatarId);
      return `
        <div class="comm-dm-row" data-chat-id="${chat.id}" data-other-uid="${otherUid}" data-other-alias="${escHtml(otherInfo.heroAlias || 'Hero')}" data-other-avatarid="${otherInfo.avatarId || 'peter'}"
             style="display:flex;align-items:center;gap:10px;padding:10px;border:2px solid var(--ink);border-radius:6px;margin-bottom:7px;background:var(--white);cursor:pointer;box-shadow:2px 2px 0 var(--ink);">
          <span style="font-size:1.4rem;flex-shrink:0;">${ava}</span>
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="font-bangers" style="font-size:0.82rem;letter-spacing:0.04em;">${escHtml(otherInfo.heroAlias || 'Hero')}</span>
              ${unread > 0 ? `<span style="background:var(--red);color:#fff;font-family:'Bangers',cursive;font-size:0.55rem;padding:1px 6px;border-radius:10px;border:1px solid var(--ink);">${unread}</span>` : ''}
            </div>
            <div class="font-comic" style="font-size:0.65rem;font-weight:700;color:var(--ink-mid);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml((chat.lastMessage || '').slice(0, 45) || 'Start the conversation!')}</div>
          </div>
          <div class="font-comic" style="font-size:0.58rem;color:var(--ink-mid);flex-shrink:0;">${relativeTime(chat.lastMessageAt)}</div>
        </div>`;
    }).join('');

    listEl.querySelectorAll('.comm-dm-row').forEach(row => {
      row.onclick = () => {
        showChatScreen(overlay, row.dataset.chatId, {
          uid: row.dataset.otherUid,
          heroAlias: row.dataset.otherAlias,
          avatarId: row.dataset.otherAvatarid,
        }, user, profile);
      };
    });

    if (autoOpenChatId) {
      const matchRow = listEl.querySelector(`[data-chat-id="${autoOpenChatId}"]`);
      if (matchRow) matchRow.click();
      else {
        // Auto-open even if not in list yet
        showChatScreen(overlay, autoOpenChatId, {}, user, profile);
      }
    }
  }).catch(e => console.error('[SPIDER-WEB] fetchUserChats error:', e));
}

function showChatScreen(overlay, chatId, otherUser, currentUser, currentProfile) {
  const contentEl = overlay.querySelector('#comm-comms-content');
  const titleEl   = overlay.querySelector('#comm-comms-header-title');
  const ava       = avatarEmoji(otherUser.avatarId);

  titleEl.innerHTML = `<button id="comm-chat-back" style="background:none;border:none;cursor:pointer;font-size:1rem;margin-right:6px;">←</button>
    ${ava} ${escHtml(otherUser.heroAlias || 'Hero')}`;

  overlay.querySelector('#comm-chat-back').onclick = () => {
    if (_chatUnsubMap[chatId]) { _chatUnsubMap[chatId](); delete _chatUnsubMap[chatId]; }
    titleEl.innerHTML = '💬 SPIDER-COMMS';
    showDMsTab(overlay, currentUser, currentProfile);
  };

  contentEl.innerHTML = `
    <div id="comm-chat-msgs" style="flex:1;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:6px;background:var(--white);"></div>
    <div style="padding:8px 12px;border-top:2px solid var(--ink);display:flex;gap:6px;background:var(--paper);">
      <textarea id="comm-chat-input" placeholder="Send a Web-Signal…" style="
        flex:1;padding:7px 10px;resize:none;height:46px;
        border:2px solid var(--ink);border-radius:5px;
        font-family:'Comic Neue',cursive;font-weight:700;font-size:0.8rem;
        box-shadow:2px 2px 0 var(--ink);outline:none;"></textarea>
      <button id="comm-chat-send" style="
        font-family:'Bangers',cursive;font-size:0.85rem;letter-spacing:0.06em;
        background:var(--red);color:#fff;
        border:2px solid var(--ink);border-radius:5px;
        padding:8px 12px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);">🕸️ SEND</button>
    </div>`;

  const msgsEl = contentEl.querySelector('#comm-chat-msgs');
  markChatRead(chatId, currentUser.uid).catch(() => {});

  // Real-time messages
  if (_chatUnsubMap[chatId]) { _chatUnsubMap[chatId](); }
  _chatUnsubMap[chatId] = listenToChatMessages(chatId, (msgs) => {
    msgsEl.innerHTML = msgs.map(m => {
      const isOwn = m.senderUid === currentUser.uid;
      return `
        <div style="display:flex;flex-direction:${isOwn ? 'row-reverse' : 'row'};align-items:flex-end;gap:5px;max-width:90%;align-self:${isOwn ? 'flex-end' : 'flex-start'};">
          ${!isOwn ? `<span style="font-size:0.9rem;flex-shrink:0;">${avatarEmoji(m.senderAvatarId)}</span>` : ''}
          <div>
            <div style="
              padding:8px 11px;border:2px solid var(--ink);border-radius:${isOwn ? '12px 12px 3px 12px' : '12px 12px 12px 3px'};
              background:${isOwn ? 'var(--red)' : 'var(--paper)'};
              color:${isOwn ? '#fff' : 'var(--ink)'};
              box-shadow:2px 2px 0 var(--ink);
              font-family:'Comic Neue',cursive;font-weight:700;font-size:0.8rem;
              word-break:break-word;max-width:220px;
            ">${escHtml(m.text)}</div>
            <div class="font-comic" style="font-size:0.55rem;color:var(--ink-mid);margin-top:2px;text-align:${isOwn ? 'right' : 'left'};">${relativeTime(m.createdAt)}</div>
          </div>
        </div>`;
    }).join('');
    msgsEl.scrollTop = msgsEl.scrollHeight;
    markChatRead(chatId, currentUser.uid).catch(() => {});
  });

  // Send
  const sendBtn = contentEl.querySelector('#comm-chat-send');
  const input   = contentEl.querySelector('#comm-chat-input');
  sendBtn.onclick = async () => {
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    sendBtn.disabled = true;
    try {
      await sendChatMessage(chatId, {
        senderUid:       currentUser.uid,
        senderAlias:     currentProfile?.heroAlias || 'Hero',
        senderAvatarId:  currentProfile?.avatarId || 'peter',
        text,
      });
    } catch (e) { console.error(e); }
    sendBtn.disabled = false;
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendBtn.click(); }
  });
}

function showLoungeTab(overlay, user, profile) {
  const contentEl = overlay.querySelector('#comm-comms-content');
  contentEl.innerHTML = `
    <div id="comm-lounge-msgs" style="flex:1;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:5px;background:var(--white);"></div>
    <div style="padding:8px 12px;border-top:2px solid var(--ink);display:flex;gap:6px;background:var(--paper);">
      <textarea id="comm-lounge-input" placeholder="Broadcast to the Spider-Web…" style="
        flex:1;padding:7px 10px;resize:none;height:46px;
        border:2px solid var(--ink);border-radius:5px;
        font-family:'Comic Neue',cursive;font-weight:700;font-size:0.8rem;
        box-shadow:2px 2px 0 var(--ink);outline:none;"></textarea>
      <button id="comm-lounge-send" style="
        font-family:'Bangers',cursive;font-size:0.82rem;letter-spacing:0.06em;
        background:var(--blue-mid);color:#fff;
        border:2px solid var(--ink);border-radius:5px;
        padding:8px 12px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);">SEND</button>
    </div>`;

  const msgsEl = contentEl.querySelector('#comm-lounge-msgs');

  if (_loungeUnsub) { _loungeUnsub(); }
  _loungeUnsub = listenToLounge((msgs) => {
    msgsEl.innerHTML = msgs.map(m => {
      const isOwn = m.uid === user.uid;
      return `
        <div style="display:flex;${isOwn ? 'flex-direction:row-reverse;' : ''}align-items:flex-end;gap:5px;max-width:90%;align-self:${isOwn ? 'flex-end' : 'flex-start'};">
          ${!isOwn ? `<span style="font-size:0.85rem;flex-shrink:0;">${avatarEmoji(m.avatarId)}</span>` : ''}
          <div>
            ${!isOwn ? `<div class="font-bangers" style="font-size:0.6rem;letter-spacing:0.04em;color:var(--ink-mid);margin-bottom:2px;">${escHtml(m.heroAlias || 'Hero')}</div>` : ''}
            <div style="
              padding:7px 10px;border:2px solid var(--ink);border-radius:${isOwn ? '10px 10px 3px 10px' : '10px 10px 10px 3px'};
              background:${isOwn ? 'var(--blue-mid)' : 'var(--paper)'};
              color:${isOwn ? '#fff' : 'var(--ink)'};
              box-shadow:2px 2px 0 var(--ink);
              font-family:'Comic Neue',cursive;font-weight:700;font-size:0.78rem;
              word-break:break-word;max-width:200px;
            ">${escHtml(m.text)}</div>
            <div class="font-comic" style="font-size:0.52rem;color:var(--ink-mid);margin-top:2px;text-align:${isOwn ? 'right' : 'left'};">${relativeTime(m.createdAt)}</div>
          </div>
        </div>`;
    }).join('');
    msgsEl.scrollTop = msgsEl.scrollHeight;
  });

  const sendBtn  = contentEl.querySelector('#comm-lounge-send');
  const input    = contentEl.querySelector('#comm-lounge-input');
  sendBtn.onclick = async () => {
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    await sendLoungeMessage({ uid: user.uid, heroAlias: profile?.heroAlias || 'Hero', avatarId: profile?.avatarId || 'peter', text });
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendBtn.click(); }
  });
}
// ─────────────────────────────────────────────────────────────────────────────
// ADMIN HQ MODAL
// ─────────────────────────────────────────────────────────────────────────────

async function showAdminHQModal() {
  const user = getCurrentUser();
  if (!isAdmin(user)) return;

  document.getElementById('comm-adminhq-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'comm-adminhq-overlay';
  overlay.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:9990;display:flex;flex-direction:column;justify-content:flex-end;`;
  overlay.innerHTML = `
    <div style="
      background:var(--paper);border-top:4px solid var(--yellow);border-radius:12px 12px 0 0;
      max-height:92vh;height:92vh;display:flex;flex-direction:column;overflow:hidden;
      box-shadow:0 -4px 20px rgba(0,0,0,0.4);">

      <div style="padding:10px 14px;border-bottom:3px solid var(--yellow);background:var(--ink);display:flex;align-items:center;">
        <div class="font-bangers" style="font-size:1.1rem;letter-spacing:0.06em;flex:1;color:var(--yellow);">👑 ADMIN HQ — PETER'S COMMAND CENTER</div>
        <button id="comm-adminhq-close" style="background:none;border:none;font-size:1.1rem;cursor:pointer;color:var(--yellow);">✕</button>
      </div>

      <!-- Tabs -->
      <div style="display:flex;border-bottom:2px solid var(--ink);background:var(--ink);">
        ${[
          {id:'radar',  label:'📡 RADAR'},
          {id:'alerts', label:'🚨 ALERTS'},
          {id:'apps',   label:'🛡️ APPS'},
          {id:'controls',label:'📌 CONTROLS'},
        ].map((t, i) => `
          <button class="comm-adminhq-tab" data-tab="${t.id}" style="
            flex:1;padding:8px 4px;font-family:'Bangers',cursive;font-size:0.68rem;letter-spacing:0.05em;
            background:${i === 0 ? 'var(--yellow)' : 'var(--ink)'};
            color:${i === 0 ? 'var(--ink)' : 'var(--yellow)'};
            border:none;border-right:${i < 3 ? '1px solid var(--yellow)' : 'none'};cursor:pointer;">
            ${t.label}
          </button>`).join('')}
      </div>

      <div id="comm-adminhq-content" style="flex:1;overflow-y:auto;padding:12px;"></div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.querySelector('#comm-adminhq-close').onclick = () => overlay.remove();
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  const contentEl = overlay.querySelector('#comm-adminhq-content');

  // Tab switching
  overlay.querySelectorAll('.comm-adminhq-tab').forEach(tab => {
    tab.onclick = () => {
      overlay.querySelectorAll('.comm-adminhq-tab').forEach(t => {
        const active = t.dataset.tab === tab.dataset.tab;
        t.style.background = active ? 'var(--yellow)' : 'var(--ink)';
        t.style.color = active ? 'var(--ink)' : 'var(--yellow)';
      });
      loadAdminTab(tab.dataset.tab, contentEl);
    };
  });

  // Load default tab
  loadAdminTab('radar', contentEl);
}

async function loadAdminTab(tabId, contentEl) {
  contentEl.innerHTML = `<div class="font-comic" style="text-align:center;padding:24px;color:var(--ink-mid);">Loading…</div>`;

  try {
    if (tabId === 'radar') {
      await loadRadarTab(contentEl);
    } else if (tabId === 'alerts') {
      await loadAlertsTab(contentEl);
    } else if (tabId === 'apps') {
      await loadAppsTab(contentEl);
    } else if (tabId === 'controls') {
      contentEl.innerHTML = `
        <div class="font-bangers" style="font-size:1rem;letter-spacing:0.06em;margin-bottom:12px;">📌 CONTENT CONTROLS</div>
        <div class="font-comic" style="font-size:0.78rem;color:var(--ink-mid);font-weight:700;">Use the post cards in the feed directly to pin/lock/delete. Admin controls appear on every post when you are signed in as Peter (Admin).</div>`;
    }
  } catch (e) {
    contentEl.innerHTML = `<div class="font-comic" style="color:var(--red);padding:16px;">Error loading admin data: ${escHtml(String(e))}</div>`;
  }
}

async function loadRadarTab(contentEl) {
  const [chats, loungeMessages] = await Promise.all([fetchAllChatsAdmin(), fetchLoungeAuditAdmin()]);

  const chatRows = chats.map(chat => {
    const [uidA, uidB] = chat.participants || [];
    const infoA = (chat.participantInfo || {})[uidA] || {};
    const infoB = (chat.participantInfo || {})[uidB] || {};
    return `
      <div class="comm-radar-row" data-chat-id="${chat.id}" style="
        display:flex;align-items:center;gap:8px;padding:9px;
        border:2px solid var(--ink);border-radius:5px;margin-bottom:7px;
        background:var(--white);cursor:pointer;box-shadow:2px 2px 0 var(--ink);">
        <div style="flex:1;min-width:0;">
          <div class="font-bangers" style="font-size:0.8rem;letter-spacing:0.04em;">
            ${avatarEmoji(infoA.avatarId)} ${escHtml(infoA.heroAlias || uidA?.slice(0,6)+'…' || '?')}
            ↔️
            ${avatarEmoji(infoB.avatarId)} ${escHtml(infoB.heroAlias || uidB?.slice(0,6)+'…' || '?')}
          </div>
          <div class="font-comic" style="font-size:0.62rem;font-weight:700;color:var(--ink-mid);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml((chat.lastMessage || '(no messages)').slice(0, 50))}</div>
        </div>
        <div class="font-comic" style="font-size:0.58rem;color:var(--ink-mid);flex-shrink:0;">${relativeTime(chat.lastMessageAt)}</div>
        <button class="comm-view-transcript" data-chat-id="${chat.id}" style="
          font-family:'Bangers',cursive;font-size:0.65rem;letter-spacing:0.05em;
          background:var(--blue-mid);color:#fff;
          border:1.5px solid var(--ink);border-radius:4px;
          padding:4px 8px;cursor:pointer;flex-shrink:0;">VIEW</button>
      </div>`;
  }).join('');

  const loungeRows = loungeMessages.slice(0, 30).map(m => `
    <div style="display:flex;align-items:flex-start;gap:6px;padding:7px;border-bottom:1px solid var(--ink);">
      <span style="font-size:0.85rem;">${avatarEmoji(m.avatarId)}</span>
      <div style="flex:1;">
        <span class="font-bangers" style="font-size:0.72rem;letter-spacing:0.04em;">${escHtml(m.heroAlias || 'Unknown')}</span>
        <span class="font-comic" style="font-size:0.65rem;font-weight:700;color:var(--ink-mid);margin-left:6px;">${relativeTime(m.createdAt)}</span>
        <div class="font-comic" style="font-size:0.75rem;font-weight:700;margin-top:2px;">${escHtml(m.text)}</div>
      </div>
      <button class="comm-del-lounge-msg" data-msg-id="${m.id}" style="background:none;border:none;cursor:pointer;font-size:0.8rem;opacity:0.5;">🗑️</button>
    </div>`).join('');

  contentEl.innerHTML = `
    <div class="font-bangers" style="font-size:1rem;letter-spacing:0.06em;margin-bottom:10px;">📡 SPIDER-RADAR — ALL CAMPUS CHATS</div>
    <div style="font-family:'Comic Neue',cursive;font-size:0.65rem;font-weight:700;color:var(--ink-mid);margin-bottom:8px;">${chats.length} active conversations tracked</div>
    <div id="comm-radar-transcript" style="display:none;margin-bottom:12px;border:2px solid var(--ink);border-radius:5px;background:var(--white);padding:8px;max-height:260px;overflow-y:auto;"></div>
    ${chatRows || '<div class="font-comic" style="color:var(--ink-mid);padding:16px;text-align:center;">No conversations yet.</div>'}

    <div class="font-bangers" style="font-size:0.9rem;letter-spacing:0.06em;margin-top:16px;margin-bottom:8px;">🕸️ WEB-LOUNGE AUDIT (Last 30 Messages)</div>
    <div style="border:2px solid var(--ink);border-radius:5px;overflow:hidden;">
      ${loungeRows || '<div class="font-comic" style="padding:12px;text-align:center;color:var(--ink-mid);">The Lounge is empty.</div>'}
    </div>`;

  // View transcript
  contentEl.querySelectorAll('.comm-view-transcript').forEach(btn => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      const chatId     = btn.dataset.chatId;
      const transcriptEl = contentEl.querySelector('#comm-radar-transcript');
      transcriptEl.style.display = 'block';
      transcriptEl.innerHTML = '<div class="font-comic" style="padding:8px;color:var(--ink-mid);">Loading transcript…</div>';
      const msgs = await fetchChatTranscriptAdmin(chatId);
      transcriptEl.innerHTML = msgs.length === 0
        ? '<div class="font-comic" style="padding:8px;color:var(--ink-mid);">No messages in this chat.</div>'
        : msgs.map(m => `
          <div style="display:flex;align-items:flex-start;gap:5px;padding:5px 0;border-bottom:1px solid #eee;">
            <span style="font-size:0.8rem;">${avatarEmoji(m.senderAvatarId)}</span>
            <div style="flex:1;">
              <span class="font-bangers" style="font-size:0.68rem;">${escHtml(m.senderAlias || 'Unknown')}</span>
              <span class="font-comic" style="font-size:0.55rem;color:var(--ink-mid);margin-left:4px;">${relativeTime(m.createdAt)}</span>
              <div class="font-comic" style="font-size:0.72rem;font-weight:700;margin-top:2px;${m.isDeleted ? 'text-decoration:line-through;color:var(--ink-mid);' : ''}">${escHtml(m.text)}</div>
            </div>
            ${!m.isDeleted ? `<button class="comm-del-chat-msg" data-chat-id="${chatId}" data-msg-id="${m.id}" style="background:none;border:none;cursor:pointer;font-size:0.75rem;opacity:0.45;">🗑️</button>` : ''}
          </div>`).join('');

      transcriptEl.querySelectorAll('.comm-del-chat-msg').forEach(b => {
        b.onclick = async () => {
          if (!confirm('Delete this message?')) return;
          await deleteMessageAdmin(b.dataset.chatId, b.dataset.msgId);
          b.closest('div[style*="border-bottom"]').style.opacity = '0.4';
        };
      });
    };
  });

  // Delete lounge message
  contentEl.querySelectorAll('.comm-del-lounge-msg').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm('Delete this lounge message?')) return;
      await deleteLoungeMessageAdmin(btn.dataset.msgId);
      btn.closest('div').style.opacity = '0.3';
    };
  });
}

async function loadAlertsTab(contentEl) {
  const reports = await fetchReports();
  if (reports.length === 0) {
    contentEl.innerHTML = `<div style="text-align:center;padding:32px;"><div style="font-size:2rem;margin-bottom:8px;">✅</div><div class="font-bangers" style="font-size:0.95rem;letter-spacing:0.06em;color:var(--ink-mid);">NO PENDING ALERTS</div><div class="font-comic" style="font-size:0.72rem;color:var(--ink-mid);">The Spider-Web is clean!</div></div>`;
    return;
  }

  contentEl.innerHTML = `
    <div class="font-bangers" style="font-size:1rem;letter-spacing:0.06em;margin-bottom:10px;">🚨 SPIDER-SENSE ALERT QUEUE (${reports.length})</div>
    ${reports.map(r => `
      <div style="padding:10px;border:2px solid var(--ink);border-radius:5px;margin-bottom:8px;background:var(--white);box-shadow:2px 2px 0 var(--ink);">
        <div class="font-bangers" style="font-size:0.78rem;letter-spacing:0.04em;">${escHtml(r.reason || 'No reason specified')}</div>
        <div class="font-comic" style="font-size:0.62rem;font-weight:700;color:var(--ink-mid);">${r.targetType?.toUpperCase()} • ${escHtml(r.targetAlias || 'Unknown')} • ${relativeTime(r.createdAt)}</div>
        <div style="display:flex;gap:6px;margin-top:7px;">
          <button class="comm-resolve-report" data-report-id="${r.id}" data-action="dismissed" style="
            font-family:'Bangers',cursive;font-size:0.72rem;letter-spacing:0.05em;
            background:var(--paper);color:var(--ink);
            border:2px solid var(--ink);border-radius:4px;
            padding:5px 10px;cursor:pointer;">✅ DISMISS</button>
          <button class="comm-resolve-report" data-report-id="${r.id}" data-action="resolved" data-post-id="${r.postId || ''}" data-target-type="${r.targetType}" data-target-id="${r.targetId}" style="
            font-family:'Bangers',cursive;font-size:0.72rem;letter-spacing:0.05em;
            background:var(--red);color:#fff;
            border:2px solid var(--ink);border-radius:4px;
            padding:5px 10px;cursor:pointer;">🗑️ PURGE CONTENT</button>
        </div>
      </div>`).join('')}`;

  contentEl.querySelectorAll('.comm-resolve-report').forEach(btn => {
    btn.onclick = async () => {
      const action = btn.dataset.action;
      if (action === 'resolved') {
        if (!confirm('Purge this content from the Spider-Web?')) return;
        const tt = btn.dataset.targetType;
        const tid = btn.dataset.targetId;
        const pid = btn.dataset.postId;
        if (tt === 'post')    await adminDeletePost(tid);
        if (tt === 'comment' && pid) await adminDeleteComment(pid, tid);
      }
      await resolveReport(btn.dataset.reportId, action);
      btn.closest('div[style*="border"]').style.opacity = '0.3';
    };
  });
}

async function loadAppsTab(contentEl) {
  const apps = await fetchModApplications();
  if (apps.length === 0) {
    contentEl.innerHTML = `<div style="text-align:center;padding:32px;"><div style="font-size:2rem;margin-bottom:8px;">🛡️</div><div class="font-bangers" style="font-size:0.95rem;letter-spacing:0.06em;color:var(--ink-mid);">NO APPLICATIONS</div><div class="font-comic" style="font-size:0.72rem;color:var(--ink-mid);">No one has applied for Web-Guardian yet.</div></div>`;
    return;
  }

  contentEl.innerHTML = `
    <div class="font-bangers" style="font-size:1rem;letter-spacing:0.06em;margin-bottom:10px;">🛡️ WEB-GUARDIAN APPLICATIONS (${apps.length})</div>
    ${apps.map(a => `
      <div style="padding:10px;border:2px solid var(--ink);border-radius:5px;margin-bottom:8px;background:var(--white);box-shadow:2px 2px 0 var(--ink);">
        <div class="font-bangers" style="font-size:0.82rem;letter-spacing:0.04em;">${escHtml(a.heroAlias || 'Unknown Hero')} <span class="font-comic" style="font-size:0.62rem;font-weight:700;color:var(--ink-mid);">${escHtml(a.email || '')}</span></div>
        <div class="font-comic" style="font-size:0.72rem;font-weight:700;color:var(--ink-mid);margin:4px 0;">${relativeTime(a.createdAt)}</div>
        <div class="font-comic" style="font-size:0.75rem;font-weight:700;line-height:1.5;margin-bottom:8px;">"${escHtml(a.reason || '')}"</div>
        <div style="display:flex;gap:6px;">
          <button class="comm-respond-app" data-uid="${a.uid}" data-status="approved" style="
            font-family:'Bangers',cursive;font-size:0.72rem;letter-spacing:0.05em;
            background:var(--blue-mid);color:#fff;
            border:2px solid var(--ink);border-radius:4px;
            padding:5px 10px;cursor:pointer;">✅ APPROVE</button>
          <button class="comm-respond-app" data-uid="${a.uid}" data-status="rejected" style="
            font-family:'Bangers',cursive;font-size:0.72rem;letter-spacing:0.05em;
            background:var(--red);color:#fff;
            border:2px solid var(--ink);border-radius:4px;
            padding:5px 10px;cursor:pointer;">❌ REJECT</button>
        </div>
      </div>`).join('')}`;

  contentEl.querySelectorAll('.comm-respond-app').forEach(btn => {
    btn.onclick = async () => {
      await respondModApplication(btn.dataset.uid, btn.dataset.status);
      btn.closest('div[style*="border"]').style.opacity = '0.3';
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPOSE MODAL
// ─────────────────────────────────────────────────────────────────────────────

async function showComposeModal(container) {
  if (!isSignedIn()) return showSignInNudge();
  const user    = getCurrentUser();
  const profile = getCurrentProfile();
  const isAdm   = isAdmin(user);

  document.getElementById('comm-compose-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'comm-compose-overlay';
  overlay.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,0.65);z-index:9900;display:flex;flex-direction:column;justify-content:flex-end;`;
  overlay.innerHTML = `
    <div style="
      background:var(--paper);border-top:4px solid var(--ink);border-radius:12px 12px 0 0;
      max-height:85vh;display:flex;flex-direction:column;overflow:hidden;">
      <div style="padding:12px 14px;border-bottom:2px solid var(--ink);display:flex;align-items:center;">
        <div class="font-bangers" style="font-size:1rem;letter-spacing:0.06em;flex:1;">✏️ NEW DISPATCH</div>
        <button id="comm-compose-close" style="background:none;border:none;font-size:1.1rem;cursor:pointer;">✕</button>
      </div>
      <div style="flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:2px;">
          <span style="font-size:1.3rem;">${avatarEmoji(profile?.avatarId || 'peter')}</span>
          <span class="font-bangers" style="font-size:0.85rem;letter-spacing:0.04em;">${escHtml(profile?.heroAlias || user?.email || 'Hero')}</span>
        </div>

        <select id="comm-compose-tag" style="padding:8px 10px;border:2px solid var(--ink);border-radius:5px;font-family:'Bangers',cursive;font-size:0.88rem;letter-spacing:0.06em;box-shadow:2px 2px 0 var(--ink);background:var(--white);outline:none;">
          <option value="question">❓ SPIDER-SENSE (Question)</option>
          <option value="notes">🧪 OSCORP NOTES (Study Notes)</option>
          <option value="meme">😂 SPIDEY MEMES (Meme)</option>
          <option value="tip">💡 WEB HACKS (Tips)</option>
          <option value="vent">🗣️ AUNT MAY'S KITCHEN (Vent)</option>
          <option value="studygroup">👥 SPIDER-SOCIETY (Study Group)</option>
          <option value="notice">📌 NOTICE</option>
          ${isAdm ? '<option value="announcement">📢 ANNOUNCE (Admin Only)</option>' : ''}
        </select>

        <input id="comm-compose-title" type="text" maxlength="120" placeholder="Dispatch title… (required)" style="
          padding:9px 11px;border:2px solid var(--ink);border-radius:5px;
          font-family:'Bangers',cursive;font-size:0.95rem;letter-spacing:0.04em;
          box-shadow:2px 2px 0 var(--ink);outline:none;">

        <textarea id="comm-compose-body" placeholder="What's your dispatch, hero?…" style="
          padding:9px 11px;resize:none;height:100px;
          border:2px solid var(--ink);border-radius:5px;
          font-family:'Comic Neue',cursive;font-weight:700;font-size:0.82rem;
          box-shadow:2px 2px 0 var(--ink);outline:none;"></textarea>

        <input id="comm-compose-image" type="url" placeholder="🖼️ Image URL or Google Drive link (optional)" style="
          padding:9px 11px;border:2px solid var(--ink);border-radius:5px;
          font-family:'Comic Neue',cursive;font-weight:700;font-size:0.75rem;
          box-shadow:2px 2px 0 var(--ink);outline:none;">

        <button id="comm-compose-submit" style="
          width:100%;padding:12px;
          font-family:'Bangers',cursive;font-size:1.05rem;letter-spacing:0.08em;
          background:var(--red);color:var(--white);
          border:3px solid var(--ink);border-radius:6px;
          box-shadow:3px 3px 0 var(--ink);cursor:pointer;">🕸️ DISPATCH TO THE WEB!</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  overlay.querySelector('#comm-compose-close').onclick = () => overlay.remove();
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  overlay.querySelector('#comm-compose-submit').onclick = async () => {
    const title    = overlay.querySelector('#comm-compose-title').value.trim();
    const body     = overlay.querySelector('#comm-compose-body').value.trim();
    const tag      = overlay.querySelector('#comm-compose-tag').value;
    const imageUrl = overlay.querySelector('#comm-compose-image').value.trim();
    const btn      = overlay.querySelector('#comm-compose-submit');

    if (!title) {
      overlay.querySelector('#comm-compose-title').style.borderColor = 'var(--red)';
      return;
    }

    btn.disabled = true;
    btn.textContent = '⏳ DISPATCHING…';
    try {
      await createPost({
        uid:       user.uid,
        heroAlias: profile?.heroAlias || user.email || 'Hero',
        avatarId:  profile?.avatarId || 'peter',
        batch:     profile?.batch || 'all',
        tag,
        title,
        body,
        imageUrl,
      });
      overlay.remove();
      _feedState.sort = 'new';
      await loadPosts(container, true);
      // Update sort UI
      const sortBtns = container.querySelectorAll('.comm-sort-btn');
      sortBtns.forEach(b => {
        const active = b.dataset.sort === 'new';
        b.style.background = active ? 'var(--ink)' : 'var(--paper)';
        b.style.color = active ? 'var(--yellow)' : 'var(--ink)';
      });
    } catch (e) {
      console.error('[SPIDER-WEB] createPost error:', e);
      btn.textContent = '⚠️ FAILED! Try Again';
      btn.disabled = false;
    }
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// REPORT MODAL
// ─────────────────────────────────────────────────────────────────────────────

function showReportModal({ postId, targetType, targetAlias }) {
  const user = getCurrentUser();
  if (!user) return;
  document.getElementById('comm-report-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'comm-report-overlay';
  overlay.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;`;
  overlay.innerHTML = `
    <div style="background:var(--paper);border:3px solid var(--ink);border-radius:8px;padding:16px;max-width:360px;width:100%;box-shadow:4px 4px 0 var(--ink);">
      <div class="font-bangers" style="font-size:1.05rem;letter-spacing:0.06em;margin-bottom:12px;">🚨 SPIDER-SENSE TINGLE</div>
      <div class="font-comic" style="font-size:0.72rem;font-weight:700;color:var(--ink-mid);margin-bottom:10px;">Why are you flagging this dispatch?</div>
      ${['📢 Spam', '⚠️ Harassment / Abuse', '🔞 Inappropriate Content', '❌ Misinformation', '📋 Academic Dishonesty', '📝 Other'].map((r, i) => `
        <label style="display:flex;align-items:center;gap:8px;padding:7px;border:2px solid var(--ink);border-radius:5px;margin-bottom:6px;cursor:pointer;font-family:'Comic Neue',cursive;font-weight:700;font-size:0.78rem;">
          <input type="radio" name="report-reason" value="${r}" style="accent-color:var(--red);">
          ${r}
        </label>`).join('')}
      <div style="display:flex;gap:8px;margin-top:12px;">
        <button id="comm-report-cancel" style="flex:1;padding:10px;font-family:'Bangers',cursive;font-size:0.88rem;letter-spacing:0.06em;background:var(--paper);color:var(--ink);border:2px solid var(--ink);border-radius:5px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);">CANCEL</button>
        <button id="comm-report-submit" style="flex:1;padding:10px;font-family:'Bangers',cursive;font-size:0.88rem;letter-spacing:0.06em;background:var(--red);color:#fff;border:2px solid var(--ink);border-radius:5px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);">🚨 REPORT</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  overlay.querySelector('#comm-report-cancel').onclick = () => overlay.remove();
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  overlay.querySelector('#comm-report-submit').onclick = async () => {
    const selected = overlay.querySelector('input[name="report-reason"]:checked');
    if (!selected) return;
    await reportContent({ reporterUid: user.uid, targetType, targetId: postId, postId, reason: selected.value, targetAlias: targetAlias || '' });
    overlay.remove();
    try { renderToast('Spider-Sense activated! Report sent to Admin HQ.'); } catch(_) {}
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// UTILITY
// ─────────────────────────────────────────────────────────────────────────────

function showSignInNudge() {
  const e = document.getElementById('comm-signin-nudge');
  if (e) { e.style.opacity = '1'; setTimeout(() => e.style.opacity = '0', 2500); return; }
  const el = document.createElement('div');
  el.id = 'comm-signin-nudge';
  el.style.cssText = `
    position:fixed;bottom:80px;left:50%;transform:translateX(-50%);
    background:var(--ink);color:var(--yellow);
    font-family:'Bangers',cursive;font-size:0.88rem;letter-spacing:0.06em;
    padding:10px 18px;border-radius:6px;border:2px solid var(--yellow);
    box-shadow:3px 3px 0 rgba(0,0,0,0.4);z-index:99999;
    transition:opacity 0.4s;`;
  el.textContent = '🕷️ Sign in to engage with the Spider-Web!';
  document.body.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 400); }, 2500);
}

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
/**
 * community-ui.js - Spider-Web Community Feed UI (Phase 4)
 * Clean, simple design matching the original Spider-Web aesthetic.
 */

import {
  fetchPosts, createPost, toggleVote, deletePost,
  fetchComments, addComment, deleteComment, toggleCommentVote,
  pinPost, lockPost, adminDeletePost, adminDeleteComment,
  reportContent, fetchReports, resolveReport,
  fetchModApplications, respondModApplication,
  fetchPublicHeroProfile, fetchUserPosts, fetchUserComments,
  sendLoungeMessage, listenToLounge,
  fetchLoungeAuditAdmin, deleteLoungeMessageAdmin, muteUserAdmin,
  checkForNewPosts,
  TAGS, TAG_COLORS, HERO_AVATARS, getAvatarEmoji, getHeroRank,
  driveThumbUrl, relativeTime, isAdminEmail,
} from './community.js';
import { getCurrentUser, getCurrentProfile, isSignedIn, isAdmin } from './auth.js';
import { renderToast } from './notifications.js';

// Feed state
let _feedState = { sort: 'hot', tag: 'all', batch: 'all', posts: [], loading: false, searchQuery: '' };
let _loungeUnsub  = null;
let _feedContainer = null;

// Avatar emoji map (actual emoji, not unicode codes)
const AV = { peter:'🕷️', miles:'🕸️', gwen:'🩷', '2099':'🔵', iron:'🔴', noir:'🖤', venom:'🩶', scarlet:'❤️', ghost:'👻', peni:'🤖', ham:'🐷', india:'🧡' };
function av(id) { return AV[id] || '🕷️'; }

// Tag icons (actual emoji)
const TI = { all:'📋', notice:'📌', question:'❓', notes:'📝', meme:'😂', tip:'💡', vent:'🗣️', announcement:'📢', studygroup:'👥' };
const TL = { all:'ALL', notice:'NOTICE', question:'QUESTION', notes:'NOTES', meme:'MEME', tip:'TIP', vent:'VENT', announcement:'ANNOUNCE', studygroup:'STUDY GROUP' };

// ─────────────────────────────────────────────────────────────────────────────
// MAIN ENTRY
// ─────────────────────────────────────────────────────────────────────────────

export async function mountCommunityFeed(container) {
  _feedContainer = container;

  // ── Cache preservation: keep post data across tab switches ──────────────────
  // Save cache fields before reset, restore them after, so _loadPosts TTL check works.
  const FEED_TTL      = 3 * 60 * 1000;
  const cachedPosts   = _feedState._allPosts;
  const cachedAt      = _feedState._fetchedAt;
  const cachedSort    = _feedState._cachedSort;
  const latestPostMs  = _feedState._latestPostMs || 0;
  const hasFreshCache = Array.isArray(cachedPosts) && cachedPosts.length > 0
    && cachedAt && (Date.now() - cachedAt) < FEED_TTL;

  _feedState = {
    sort: cachedSort || 'hot', tag: 'all', batch: 'all',
    posts: [], loading: false, searchQuery: '',
    // Restore cache so _loadPosts TTL check works on re-mount
    _allPosts:     hasFreshCache ? cachedPosts : undefined,
    _fetchedAt:    hasFreshCache ? cachedAt    : undefined,
    _cachedSort:   hasFreshCache ? cachedSort  : undefined,
    _latestPostMs: latestPostMs,
  };

  const user  = getCurrentUser();
  const isAdm = isAdmin(user);

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;min-height:100%;">

      <!-- Header -->
      <div class="panel panel-paper" style="padding:10px 12px 8px;border-bottom:var(--border-thick);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
          <div>
            <div class="font-bangers" style="font-size:1.3rem;letter-spacing:0.06em;color:var(--ink);line-height:1;">🕸️ SPIDER-WEB</div>
            <div class="font-comic" style="font-size:0.62rem;color:var(--ink-mid);font-weight:700;">BMU College Community</div>
          </div>
          <div style="display:flex;gap:5px;align-items:center;">
            ${isAdm ? `<button id="cw-admin" style="${_btnStyle('var(--yellow)','var(--ink)')}">👑 ADMIN</button>` : ''}
            <button id="cw-refresh" title="Check for new posts" style="${_btnStyle('var(--paper-dark)','var(--ink)')}">🔄</button>
            <button id="cw-comms" style="${_btnStyle('#1565C0','#fff')}">🕸️ LOUNGE</button>
            <button id="cw-post" style="${_btnStyle('var(--red)','#fff')}">✏️ POST</button>
          </div>
        </div>

        <!-- Sort tabs -->
        <div style="display:flex;gap:4px;margin-bottom:6px;">
          ${['hot','new','top'].map((s,i) => `<button class="cw-sort" data-sort="${s}" style="${_sortStyle(s===(_feedState.sort||'hot'))}">${['🔥 BUZZING','✨ FRESH','🏆 TOP'][i]}</button>`).join('')}
        </div>

        <!-- Tag pills (scrollable) -->
        <div style="display:flex;gap:4px;overflow-x:auto;padding-bottom:2px;scrollbar-width:none;">
          ${Object.entries(TI).map(([id,icon]) => `<button class="cw-tag" data-tag="${id}" style="${_tagStyle(id==='all')}">${icon} ${TL[id]}</button>`).join('')}
        </div>
      </div>

      <!-- Feed -->
      <div id="cw-list" style="display:flex;flex-direction:column;gap:var(--panel-gap);padding:var(--panel-gap);background:var(--ink);">
        <div style="background:var(--paper);padding:24px;text-align:center;" class="panel panel-paper">
          <div class="font-bangers" style="font-size:1rem;color:var(--ink-mid);">⏳ SPINNING THE WEB…</div>
        </div>
      </div>

      <!-- Load more -->
      <div id="cw-more" style="padding:8px;background:var(--ink);display:none;">
        <button id="cw-loadmore" style="width:100%;padding:10px;font-family:'Bangers',cursive;font-size:0.88rem;letter-spacing:0.06em;background:var(--paper);color:var(--ink);border:3px solid var(--ink);border-radius:5px;box-shadow:3px 3px 0 var(--ink);cursor:pointer;">⬇️ LOAD MORE</button>
      </div>
    </div>`;

  _wireEvents(container);
  await _loadPosts(container, true);
}



function _btnStyle(bg, color) {
  return `font-family:'Bangers',cursive;font-size:0.75rem;letter-spacing:0.06em;background:${bg};color:${color};border:2px solid var(--ink);border-radius:5px;padding:6px 10px;cursor:pointer;box-shadow:2px 2px 0 var(--ink)`;
}
function _sortStyle(active) {
  return `font-family:'Bangers',cursive;font-size:0.65rem;letter-spacing:0.06em;padding:5px 8px;border:2px solid var(--ink);border-radius:4px;cursor:pointer;white-space:nowrap;box-shadow:2px 2px 0 var(--ink);background:${active?'var(--ink)':'var(--paper)'};color:${active?'var(--yellow)':'var(--ink)'}`;
}
function _tagStyle(active) {
  return `font-family:'Bangers',cursive;font-size:0.58rem;letter-spacing:0.06em;padding:4px 7px;border:2px solid var(--ink);border-radius:4px;cursor:pointer;white-space:nowrap;box-shadow:2px 2px 0 var(--ink);background:${active?'var(--ink)':'var(--white)'};color:${active?'var(--white)':'var(--ink)'}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// POST CARD  (clean, simple — close to original design)
// ─────────────────────────────────────────────────────────────────────────────

function _postCard(post, uid, email) {
  const tc   = TAG_COLORS[post.tag] || { bg:'#111', text:'#fff' };
  const icon = TI[post.tag] || '📌';
  const lbl  = TL[post.tag] || (post.tag||'').toUpperCase();
  const thwips     = (post.thwips || post.upvotes || 0);
  const thwippedBy = post.thwippedBy || post.upvotedBy || [];
  const myThwip    = uid && thwippedBy.includes(uid);
  const isOwn      = uid && post.uid === uid;
  const isAdm      = isAdmin({ email });
  const thumb      = driveThumbUrl(post.imageUrl);
  const ava        = av(post.avatarId);
  const isPostAdm  = isAdminEmail(post.email || '');

  const bodyText  = post.body || '';
  const shortBody = bodyText.length > 250
    ? linkify(bodyText.slice(0,250)) + `<span class="cw-readmore" data-id="${post.id}" style="color:#1565C0;cursor:pointer;font-weight:700;">… read more</span>`
    : linkify(bodyText);

  return `
    <div class="panel panel-paper cw-card" data-id="${post.id}" style="padding:0;overflow:hidden;${post.isPinned?'border-color:var(--yellow);border-width:3px;':''}">
      ${post.isPinned ? `<div style="background:var(--yellow);padding:3px 10px;font-family:'Bangers',cursive;font-size:0.6rem;letter-spacing:0.1em;color:var(--ink);">📌 PINNED BY ADMIN</div>` : ''}
      ${post.isLocked ? `<div style="background:#e8e8e8;padding:3px 10px;font-family:'Bangers',cursive;font-size:0.6rem;letter-spacing:0.1em;color:var(--ink-mid);">🔒 THREAD LOCKED</div>` : ''}
      <div style="padding:10px 12px;">
        <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-bottom:6px;">
          <span class="cw-herolink" data-uid="${post.uid}" style="cursor:pointer;font-size:1rem;">${ava}</span>
          <span class="cw-herolink font-bangers" data-uid="${post.uid}" style="font-size:0.78rem;letter-spacing:0.04em;cursor:pointer;color:var(--ink);">${escHtml(post.heroAlias || 'Hero')}</span>
          ${isPostAdm ? `<span style="font-family:'Bangers',cursive;font-size:0.5rem;background:var(--yellow);color:var(--ink);padding:1px 5px;border:1px solid var(--ink);border-radius:3px;">👑 ADMIN</span>` : ''}
          ${post.batch && post.batch !== 'all' ? `<span style="font-family:'Bangers',cursive;font-size:0.5rem;background:#1565C0;color:#fff;padding:1px 6px;border:1.5px solid var(--ink);border-radius:3px;">BATCH ${escHtml(post.batch)}</span>` : ''}
          <span style="font-family:'Bangers',cursive;font-size:0.5rem;background:${tc.bg};color:${tc.text};padding:1px 6px;border:1.5px solid var(--ink);border-radius:3px;">${icon} ${lbl}</span>
          <span style="margin-left:auto;font-family:'Comic Neue',cursive;font-size:0.6rem;color:var(--ink-mid);font-weight:700;">${relativeTime(post.createdAt)}</span>
          ${isOwn||isAdm ? `<button class="cw-del" data-id="${post.id}" style="background:none;border:none;cursor:pointer;font-size:0.8rem;opacity:0.45;padding:1px;">🗑️</button>` : ''}
          ${isAdm ? `
            <button class="cw-pin" data-id="${post.id}" data-v="${post.isPinned}" style="background:none;border:none;cursor:pointer;font-size:0.8rem;opacity:0.55;padding:1px;">${post.isPinned?'📍':'📌'}</button>
            <button class="cw-lock" data-id="${post.id}" data-v="${post.isLocked}" style="background:none;border:none;cursor:pointer;font-size:0.8rem;opacity:0.55;padding:1px;">${post.isLocked?'🔓':'🔒'}</button>
          ` : ''}
        </div>

        <div class="font-bangers" style="font-size:1.05rem;letter-spacing:0.04em;line-height:1.2;color:var(--ink);margin-bottom:5px;">${escHtml(post.title)}</div>

        ${bodyText ? `<div class="font-comic" style="font-size:0.78rem;font-weight:700;color:var(--ink-mid);line-height:1.5;margin-bottom:8px;white-space:pre-line;">${shortBody}</div>` : ''}

        ${thumb
          ? `<div style="margin-bottom:8px;border:2px solid var(--ink);border-radius:4px;overflow:hidden;max-height:180px;"><img src="${thumb}" alt="" style="width:100%;object-fit:cover;display:block;" loading="lazy" onerror="this.parentElement.style.display='none'"></div>`
          : post.imageUrl
            ? `<a href="${escHtml(post.imageUrl)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" style="display:flex;align-items:center;gap:6px;margin-bottom:8px;padding:8px 10px;border:2px solid var(--ink);border-radius:5px;background:var(--white);box-shadow:2px 2px 0 var(--ink);text-decoration:none;color:var(--ink);overflow:hidden;"><span style="font-size:1rem;flex-shrink:0;">🔗</span><span class="font-comic" style="font-size:0.7rem;font-weight:700;color:#1565C0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(post.imageUrl.length>60?post.imageUrl.slice(0,60)+'…':post.imageUrl)}</span></a>`
            : ''
        }

        <!-- ▲ THWIP + 💬 Comments only — no splat -->
        <div style="display:flex;align-items:center;gap:5px;">
          <button class="cw-thwip" data-id="${post.id}" style="display:flex;align-items:center;gap:3px;font-family:'Bangers',cursive;font-size:0.82rem;letter-spacing:0.05em;padding:4px 9px;border:2px solid var(--ink);border-radius:4px;background:${myThwip?'var(--red)':'var(--white)'};color:${myThwip?'#fff':'var(--ink)'};box-shadow:2px 2px 0 var(--ink);cursor:pointer;">▲ ${thwips}</button>
          <button class="cw-cmt" data-id="${post.id}" style="display:flex;align-items:center;gap:3px;font-family:'Bangers',cursive;font-size:0.82rem;letter-spacing:0.05em;padding:4px 9px;border:2px solid var(--ink);border-radius:4px;background:var(--white);color:var(--ink);box-shadow:2px 2px 0 var(--ink);cursor:pointer;">💬 ${post.commentCount || 0}</button>
          <button class="cw-report" data-id="${post.id}" data-alias="${escHtml(post.heroAlias||'')}" style="background:none;border:none;cursor:pointer;font-size:0.7rem;color:var(--ink-mid);opacity:0.45;padding:2px;" title="Report">🚨</button>
        </div>
      </div>
    </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// FEED LOADING & RENDERING
// ─────────────────────────────────────────────────────────────────────────────

async function _loadPosts(container, reset = false) {
  if (_feedState.loading) return;

  // ── Feed cache: tag/batch switches reuse cached posts (0 Firestore reads) ──
  // Only skip network when: reset=true, same sort as cache, cache < 3 min old
  const FEED_TTL = 3 * 60 * 1000;
  if (reset
      && _feedState._allPosts
      && _feedState._cachedSort === _feedState.sort
      && (Date.now() - _feedState._fetchedAt) < FEED_TTL) {
    let cached = _feedState._allPosts;
    if (_feedState.tag   !== 'all') cached = cached.filter(p => p.tag   === _feedState.tag);
    if (_feedState.batch !== 'all') cached = cached.filter(p => p.batch === _feedState.batch || p.batch === 'all');
    _feedState.posts = cached;
    _renderPosts(container);
    return;
  }

  _feedState.loading = true;
  try {
    // Always fetch with tag='all' so allPosts cache covers all tag filters
    const { posts } = await fetchPosts({ sort: _feedState.sort, tag: 'all', batch: 'all' });

    // Store unfiltered result as cache
    _feedState._allPosts   = posts;
    _feedState._cachedSort = _feedState.sort;
    _feedState._fetchedAt  = Date.now();

    // Track newest post time for smart refresh (checkForNewPosts comparison)
    if (posts.length > 0) {
      const toMs = p => p.createdAt?.toMillis?.() ?? (p.createdAt?.seconds ?? 0) * 1000;
      _feedState._latestPostMs = Math.max(...posts.map(toMs));
    }

    // Apply tag/batch for display
    let filtered = posts;
    if (_feedState.tag   !== 'all') filtered = filtered.filter(p => p.tag   === _feedState.tag);
    if (_feedState.batch !== 'all') filtered = filtered.filter(p => p.batch === _feedState.batch || p.batch === 'all');

    if (reset) _feedState.posts = filtered;
    else       _feedState.posts = [..._feedState.posts, ...filtered];

    _renderPosts(container);
  } catch (e) {
    console.error('[SPIDER-WEB] Load error:', e);
    const list = container.querySelector('#cw-list');
    if (list) list.innerHTML = `<div class="panel panel-paper" style="padding:20px;text-align:center;"><div class="font-bangers" style="font-size:0.9rem;color:var(--red);">⚠️ FAILED TO LOAD — CHECK CONSOLE</div><div class="font-comic" style="font-size:0.7rem;margin-top:4px;color:var(--ink-mid);font-weight:700;">${escHtml(String(e))}</div></div>`;
  } finally {
    _feedState.loading = false;
  }
}


function _renderPosts(container) {
  const list  = container.querySelector('#cw-list');
  if (!list) return;

  const user  = getCurrentUser();
  const uid   = user?.uid || null;
  const email = user?.email || '';

  let posts = _feedState.posts;
  if (_feedState.searchQuery) {
    const q = _feedState.searchQuery.toLowerCase();
    posts = posts.filter(p =>
      (p.title||'').toLowerCase().includes(q) ||
      (p.body||'').toLowerCase().includes(q)  ||
      (p.heroAlias||'').toLowerCase().includes(q)
    );
  }

  if (posts.length === 0) {
    list.innerHTML = `
      <div class="panel panel-paper" style="padding:32px;text-align:center;">
        <div style="font-size:2.5rem;margin-bottom:8px;">🕸️</div>
        <div class="font-bangers" style="font-size:1.1rem;letter-spacing:0.06em;color:var(--ink-mid);">NO DISPATCHES YET</div>
        <div class="font-comic" style="font-size:0.75rem;color:var(--ink-mid);margin-top:5px;font-weight:700;">Be the first to web-sling some knowledge!</div>
      </div>`;
    _wirePosts(container);
    return;
  }

  list.innerHTML = posts.map(p => _postCard(p, uid, email)).join('');
  _wirePosts(container);
}

function _wireEvents(container) {
  // Sort
  container.querySelectorAll('.cw-sort').forEach(btn => {
    btn.onclick = async () => {
      _feedState.sort = btn.dataset.sort;
      container.querySelectorAll('.cw-sort').forEach(b => {
        const a = b.dataset.sort === btn.dataset.sort;
        b.style.background = a ? 'var(--ink)' : 'var(--paper)';
        b.style.color      = a ? 'var(--yellow)' : 'var(--ink)';
      });
      await _loadPosts(container, true);
    };
  });

  // Tags
  container.querySelectorAll('.cw-tag').forEach(btn => {
    btn.onclick = async () => {
      _feedState.tag = btn.dataset.tag;
      container.querySelectorAll('.cw-tag').forEach(b => {
        const a = b.dataset.tag === btn.dataset.tag;
        b.style.background = a ? 'var(--ink)' : 'var(--white)';
        b.style.color      = a ? 'var(--white)' : 'var(--ink)';
      });
      await _loadPosts(container, true);
    };
  });

  // Header buttons
  const postBtn = container.querySelector('#cw-post');
  if (postBtn) postBtn.onclick = () => {
    if (!isSignedIn()) return showSignInNudge();
    _showComposeModal(container);
  };

  const commsBtn = container.querySelector('#cw-comms');
  if (commsBtn) commsBtn.onclick = () => {
    if (!isSignedIn()) return showSignInNudge();
    showSpiderCommsDrawer();
  };

  const adminBtn = container.querySelector('#cw-admin');
  if (adminBtn) adminBtn.onclick = () => _showAdminHQ();

  // Smart refresh — 1 read to check, 30 reads only if new posts exist
  const refreshBtn = container.querySelector('#cw-refresh');
  if (refreshBtn) refreshBtn.onclick = async () => {
    if (refreshBtn.disabled) return;
    refreshBtn.disabled = true;
    refreshBtn.textContent = '⏳';
    try {
      const hasNew = await checkForNewPosts(_feedState._latestPostMs || 0);
      if (!hasNew) {
        renderToast('All caught up! 🕷️', 'No new posts since your last refresh.', '✅', 2500);
      } else {
        _feedState._fetchedAt = 0; // bust cache, force fresh fetch
        await _loadPosts(container, true);
      }
    } catch (_) {
      await _loadPosts(container, true); // on error, just refresh
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.textContent = '🔄';
    }
  };
}

function _wirePosts(container) {
  const user    = getCurrentUser();
  const uid     = user?.uid || null;
  const profile = getCurrentProfile();
  const isAdm   = isAdmin(user);

  // Read more toggle
  container.querySelectorAll('.cw-readmore').forEach(el => {
    el.onclick = e => {
      e.stopPropagation();
      const id   = el.dataset.id;
      const post = _feedState.posts.find(p => p.id === id);
      if (!post) return;
      const parent = el.closest('.font-comic');
      if (parent) parent.innerHTML = linkify(post.body || '');
    };
  });

  // THWIP (upvote)
  container.querySelectorAll('.cw-thwip').forEach(btn => {
    btn.onclick = async () => {
      if (!uid) return showSignInNudge();
      if (btn.disabled) return;
      const post = _feedState.posts.find(p => p.id === btn.dataset.id);
      if (!post) return;
      btn.disabled = true;
      try {
        const result = await toggleVote(post.id, uid, 'up');
        if (result) {
          post.thwips = result.thwips; post.splats = result.splats;
          // Normalise: always work off thwippedBy in local state (migrate upvotedBy across)
          const tw = [...(post.thwippedBy || []), ...(post.upvotedBy || [])].filter((x,i,a)=>a.indexOf(x)===i);
          const sp = post.splattedBy || [];
          if (result.thwipped) {
            post.thwippedBy  = [...tw.filter(x=>x!==uid), uid];
            post.upvotedBy   = (post.upvotedBy || []).filter(x=>x!==uid);
            post.splattedBy  = sp.filter(x=>x!==uid);
          } else {
            // Un-voted — remove from BOTH thwippedBy and upvotedBy in local state
            post.thwippedBy  = tw.filter(x=>x!==uid);
            post.upvotedBy   = (post.upvotedBy || []).filter(x=>x!==uid);
          }
          if (showPublicProfileModal._c) showPublicProfileModal._c.delete(post.uid);
          _renderPosts(container);
        }
      } finally {
        btn.disabled = false;
      }
    };
  });



  // SPLAT (downvote)
  container.querySelectorAll('.cw-splat').forEach(btn => {
    btn.onclick = async () => {
      if (!uid) return showSignInNudge();
      const post = _feedState.posts.find(p => p.id === btn.dataset.id);
      if (!post) return;
      const result = await toggleVote(post.id, uid, 'down');
      if (result) {
        post.thwips = result.thwips; post.splats = result.splats;
        const tw = post.thwippedBy || []; const sp = post.splattedBy || [];
        if (result.splatted) { post.splattedBy = [...sp.filter(x=>x!==uid), uid]; post.thwippedBy = tw.filter(x=>x!==uid); }
        else { post.splattedBy = sp.filter(x=>x!==uid); }
        _renderPosts(container);
      }
    };
  });

  // Comments
  container.querySelectorAll('.cw-cmt').forEach(btn => {
    btn.onclick = () => {
      const post = _feedState.posts.find(p => p.id === btn.dataset.id);
      if (post) _showCommentSheet(post, container);
    };
  });

  // Delete post
  container.querySelectorAll('.cw-del').forEach(btn => {
    btn.onclick = async e => {
      e.stopPropagation();
      if (!confirm('Delete this dispatch?')) return;
      await (isAdm ? adminDeletePost(btn.dataset.id) : deletePost(btn.dataset.id));
      _feedState.posts = _feedState.posts.filter(p => p.id !== btn.dataset.id);
      _renderPosts(container);
    };
  });

  // Pin (admin)
  container.querySelectorAll('.cw-pin').forEach(btn => {
    btn.onclick = async e => {
      e.stopPropagation();
      const isPinned = btn.dataset.v === 'true';
      await pinPost(btn.dataset.id, !isPinned);
      const p = _feedState.posts.find(x => x.id === btn.dataset.id);
      if (p) { p.isPinned = !isPinned; _renderPosts(container); }
    };
  });

  // Lock (admin)
  container.querySelectorAll('.cw-lock').forEach(btn => {
    btn.onclick = async e => {
      e.stopPropagation();
      const isLocked = btn.dataset.v === 'true';
      await lockPost(btn.dataset.id, !isLocked);
      const p = _feedState.posts.find(x => x.id === btn.dataset.id);
      if (p) { p.isLocked = !isLocked; _renderPosts(container); }
    };
  });

  // Report
  container.querySelectorAll('.cw-report').forEach(btn => {
    btn.onclick = e => {
      e.stopPropagation();
      if (!uid) return;
      _showReportModal({ postId: btn.dataset.id, targetType: 'post', targetAlias: btn.dataset.alias });
    };
  });

  // Hero link
  container.querySelectorAll('.cw-herolink').forEach(el => {
    el.onclick = e => {
      e.stopPropagation();
      if (el.dataset.uid) showPublicProfileModal(el.dataset.uid);
    };
  });
}
// ─────────────────────────────────────────────────────────────────────────────
// COMPOSE MODAL
// ─────────────────────────────────────────────────────────────────────────────

async function _showComposeModal(container) {
  const user    = getCurrentUser();
  const profile = getCurrentProfile();
  document.getElementById('cw-compose')?.remove();

  const ov = document.createElement('div');
  ov.id = 'cw-compose';
  ov.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:9900;display:flex;flex-direction:column;justify-content:flex-end;`;
  ov.innerHTML = `
    <div style="background:var(--paper);border-top:4px solid var(--ink);border-radius:12px 12px 0 0;max-height:85vh;overflow-y:auto;">
      <div style="padding:12px 14px;border-bottom:2px solid var(--ink);display:flex;align-items:center;">
        <div class="font-bangers" style="font-size:1rem;letter-spacing:0.06em;flex:1;">✏️ NEW DISPATCH</div>
        <button id="cw-compose-close" style="background:none;border:none;font-size:1.1rem;cursor:pointer;">✕</button>
      </div>
      <div style="padding:14px;display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;align-items:center;gap:7px;">
          <span style="font-size:1.2rem;">${av(profile?.avatarId||'peter')}</span>
          <span class="font-bangers" style="font-size:0.85rem;letter-spacing:0.04em;">${escHtml(profile?.heroAlias||user?.email||'Hero')}</span>
        </div>

        <select id="cw-tag-sel" style="padding:8px 10px;border:2px solid var(--ink);border-radius:5px;font-family:'Bangers',cursive;font-size:0.85rem;letter-spacing:0.05em;box-shadow:2px 2px 0 var(--ink);background:var(--white);outline:none;">
          <option value="question">❓ QUESTION (Spider-Sense)</option>
          <option value="notes">📝 NOTES (Oscorp Intel)</option>
          <option value="meme">😂 MEME (Spidey Meme)</option>
          <option value="tip">💡 TIP (Web Hack)</option>
          <option value="vent">🗣️ VENT (Aunt May's Kitchen)</option>
          <option value="studygroup">👥 STUDY GROUP (Spider-Society)</option>
          <option value="notice">📌 NOTICE</option>
          ${isAdmin(user) ? '<option value="announcement">📢 ANNOUNCE (Admin Only)</option>' : ''}
        </select>

        <input id="cw-title-inp" type="text" maxlength="120" placeholder="Title… (required)" style="padding:9px 11px;border:2px solid var(--ink);border-radius:5px;font-family:'Bangers',cursive;font-size:0.95rem;letter-spacing:0.04em;box-shadow:2px 2px 0 var(--ink);outline:none;">

        <textarea id="cw-body-inp" placeholder="What's your dispatch, hero?…" style="padding:9px 11px;resize:none;height:90px;border:2px solid var(--ink);border-radius:5px;font-family:'Comic Neue',cursive;font-weight:700;font-size:0.82rem;box-shadow:2px 2px 0 var(--ink);outline:none;"></textarea>

        <input id="cw-img-inp" type="text" placeholder="🔗 Attach a link — YouTube, Instagram, image, anything (optional)" style="padding:8px 11px;border:2px solid var(--ink);border-radius:5px;font-family:'Comic Neue',cursive;font-weight:700;font-size:0.75rem;box-shadow:2px 2px 0 var(--ink);outline:none;">

        <button id="cw-compose-sub" style="width:100%;padding:12px;font-family:'Bangers',cursive;font-size:1rem;letter-spacing:0.08em;background:var(--red);color:#fff;border:3px solid var(--ink);border-radius:6px;box-shadow:3px 3px 0 var(--ink);cursor:pointer;">🕸️ DISPATCH TO THE WEB!</button>
      </div>
    </div>`;
  document.body.appendChild(ov);

  ov.querySelector('#cw-compose-close').onclick = () => ov.remove();
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });

  ov.querySelector('#cw-compose-sub').onclick = async () => {
    const title    = ov.querySelector('#cw-title-inp').value.trim();
    const body     = ov.querySelector('#cw-body-inp').value.trim();
    const tag      = ov.querySelector('#cw-tag-sel').value;
    const imageUrl = ov.querySelector('#cw-img-inp').value.trim();
    const btn      = ov.querySelector('#cw-compose-sub');
    if (!title) { ov.querySelector('#cw-title-inp').style.borderColor='var(--red)'; return; }
    btn.disabled = true; btn.textContent = '⏳ DISPATCHING…';
    try {
      await createPost({ uid: user.uid, heroAlias: profile?.heroAlias||user.email||'Hero', avatarId: profile?.avatarId||'peter', batch: profile?.batch||'all', tag, title, body, imageUrl });
      ov.remove();
      _feedState.sort = 'new';
      // Update sort UI
      const sortBtns = container.querySelectorAll('.cw-sort');
      sortBtns.forEach(b => {
        const a = b.dataset.sort === 'new';
        b.style.background = a ? 'var(--ink)' : 'var(--paper)';
        b.style.color = a ? 'var(--yellow)' : 'var(--ink)';
      });
      await _loadPosts(container, true);
    } catch (err) {
      console.error('[SPIDER-WEB] createPost error:', err);
      btn.disabled = false; btn.textContent = '⚠️ FAILED — Try Again';
    }
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// COMMENT SHEET
// ─────────────────────────────────────────────────────────────────────────────

async function _showCommentSheet(post, feedContainer) {
  const user    = getCurrentUser();
  const uid     = user?.uid || null;
  const profile = getCurrentProfile();
  const isAdm   = isAdmin(user);

  document.getElementById('cw-comment-ov')?.remove();
  const ov = document.createElement('div');
  ov.id = 'cw-comment-ov';
  ov.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:9900;display:flex;flex-direction:column;justify-content:flex-end;`;
  ov.innerHTML = `
    <div style="background:var(--paper);border-top:4px solid var(--ink);border-radius:12px 12px 0 0;max-height:88vh;height:88vh;display:flex;flex-direction:column;">
      <div style="padding:11px 14px;border-bottom:2px solid var(--ink);display:flex;align-items:center;gap:8px;flex-shrink:0;">
        <div class="font-bangers" style="font-size:0.95rem;letter-spacing:0.04em;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(post.title)}</div>
        ${post.isLocked ? `<span style="font-family:'Bangers',cursive;font-size:0.55rem;background:#e8e8e8;color:var(--ink-mid);padding:2px 6px;border:1.5px solid var(--ink-mid);border-radius:3px;">🔒 LOCKED</span>` : ''}
        <button id="cw-cmt-close" style="background:none;border:none;font-size:1.1rem;cursor:pointer;flex-shrink:0;">✕</button>
      </div>
      <div id="cw-cmt-list" style="flex:1;overflow-y:auto;padding:10px 12px;display:flex;flex-direction:column;gap:4px;">
        <div class="font-comic" style="text-align:center;padding:20px;color:var(--ink-mid);font-weight:700;">Loading…</div>
      </div>
      ${(!post.isLocked || isAdm) && uid ? `
        <div id="cw-reply-bar" style="padding:2px 12px;font-family:'Comic Neue',cursive;font-size:0.65rem;font-weight:700;color:var(--blue-mid);background:var(--yellow);display:none;"></div>
        <div style="padding:8px 12px;border-top:2px solid var(--ink);display:flex;gap:6px;flex-shrink:0;">
          <textarea id="cw-cmt-inp" placeholder="Add your web-line…" style="flex:1;padding:7px 10px;resize:none;height:44px;border:2px solid var(--ink);border-radius:5px;font-family:'Comic Neue',cursive;font-weight:700;font-size:0.8rem;box-shadow:2px 2px 0 var(--ink);outline:none;"></textarea>
          <button id="cw-cmt-send" style="font-family:'Bangers',cursive;font-size:0.82rem;letter-spacing:0.06em;background:var(--red);color:#fff;border:2px solid var(--ink);border-radius:5px;padding:8px 12px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);">SEND</button>
        </div>` :
        (!uid ? `<div style="padding:10px 14px;border-top:2px solid var(--ink);text-align:center;font-family:'Comic Neue',cursive;font-size:0.78rem;color:var(--ink-mid);font-weight:700;flex-shrink:0;">Sign in to join the web-thread! 🕷️</div>`
              : `<div style="padding:10px 14px;border-top:2px solid var(--ink);text-align:center;font-family:'Bangers',cursive;font-size:0.82rem;letter-spacing:0.05em;color:var(--ink-mid);flex-shrink:0;">🔒 THREAD LOCKED</div>`)
      }
    </div>`;
  document.body.appendChild(ov);

  ov.querySelector('#cw-cmt-close').onclick = () => ov.remove();
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });

  let replyParentId = null;
  let replyToAlias  = null;
  const listEl  = ov.querySelector('#cw-cmt-list');
  const replyBar = ov.querySelector('#cw-reply-bar');

  async function refresh() {
    const comments = await fetchComments(post.id);
    _renderComments(listEl, comments, post.id, uid, isAdm, (parentId, alias) => {
      replyParentId = parentId; replyToAlias = alias;
      if (replyBar) { replyBar.style.display='block'; replyBar.textContent=`↩ Replying to @${alias} — tap Send`; }
      const inp = ov.querySelector('#cw-cmt-inp');
      if (inp) { inp.placeholder = `Reply to @${alias}…`; inp.focus(); }
    });
    listEl.scrollTop = listEl.scrollHeight;
  }
  await refresh();

  const sendBtn = ov.querySelector('#cw-cmt-send');
  const inp     = ov.querySelector('#cw-cmt-inp');
  if (sendBtn && inp) {
    sendBtn.onclick = async () => {
      const body = inp.value.trim(); if (!body) return;
      sendBtn.disabled = true; sendBtn.textContent = '…';
      try {
        await addComment(post.id, { uid, heroAlias: profile?.heroAlias||'Hero', avatarId: profile?.avatarId||'peter', body, parentId: replyParentId, replyToAlias });
        inp.value = ''; replyParentId = null; replyToAlias = null;
        if (replyBar) { replyBar.style.display='none'; }
        inp.placeholder = 'Add your web-line…';
        const p = _feedState.posts.find(x => x.id === post.id);
        if (p) { p.commentCount = (p.commentCount||0)+1; _renderPosts(feedContainer); }
        await refresh();
      } catch(e) { console.error(e); }
      finally { sendBtn.disabled=false; sendBtn.textContent='SEND'; }
    };
    inp.addEventListener('keydown', e => { if (e.key==='Enter'&&!e.shiftKey) { e.preventDefault(); sendBtn.click(); } });
  }
}

function _renderComments(listEl, comments, postId, uid, isAdm, onReply) {
  if (!comments.length) {
    listEl.innerHTML = `<div class="font-comic" style="text-align:center;padding:24px;color:var(--ink-mid);font-weight:700;">🕸️ No web-lines yet — be the first!</div>`;
    return;
  }
  const roots = comments.filter(c => !c.parentId);
  const kids  = {};
  comments.filter(c => c.parentId).forEach(c => { (kids[c.parentId] = kids[c.parentId]||[]).push(c); });

  function row(c, depth=0) {
    const ava   = av(c.avatarId);
    const ind   = depth > 0 ? `margin-left:${Math.min(depth,3)*14}px;padding-left:8px;border-left:2px solid var(--ink);` : '';
    const isOwn = uid && c.uid === uid;
    return `
      <div class="cw-ci" data-cid="${c.id}" style="${ind}padding:7px 0;">
        <div style="display:flex;align-items:flex-start;gap:5px;">
          <span class="cw-hl" data-uid="${c.uid}" style="font-size:0.85rem;cursor:pointer;flex-shrink:0;">${ava}</span>
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-bottom:2px;">
              <span class="cw-hl font-bangers" data-uid="${c.uid}" style="font-size:0.7rem;letter-spacing:0.04em;cursor:pointer;">${escHtml(c.heroAlias||'Hero')}</span>
              ${c.replyToAlias ? `<span class="font-comic" style="font-size:0.58rem;color:var(--blue-mid);font-weight:700;">↩ @${escHtml(c.replyToAlias)}</span>` : ''}
              <span class="font-comic" style="font-size:0.55rem;color:var(--ink-mid);font-weight:700;">${relativeTime(c.createdAt)}</span>
              ${isOwn||isAdm ? `<button class="cw-cdel" data-pid="${postId}" data-cid="${c.id}" style="background:none;border:none;cursor:pointer;font-size:0.65rem;opacity:0.4;padding:1px;">🗑️</button>` : ''}
            </div>
            <div class="font-comic" style="font-size:0.78rem;font-weight:700;line-height:1.5;white-space:pre-line;">${escHtml(c.body)}</div>
            <div style="display:flex;gap:5px;margin-top:4px;align-items:center;">
              <button class="cw-cthwip" data-pid="${postId}" data-cid="${c.id}" style="font-family:'Bangers',cursive;font-size:0.65rem;letter-spacing:0.04em;padding:2px 6px;border:1.5px solid var(--ink);border-radius:3px;cursor:pointer;background:${(c.thwippedBy||[]).includes(uid)?'var(--red)':'var(--white)'};color:${(c.thwippedBy||[]).includes(uid)?'#fff':'var(--ink)'};">▲ ${c.thwips||0}</button>
              ${uid ? `<button class="cw-reply" data-cid="${c.id}" data-alias="${escHtml(c.heroAlias||'Hero')}" style="background:none;border:none;cursor:pointer;font-family:'Bangers',cursive;font-size:0.62rem;color:var(--blue-mid);">↩ Reply</button>` : ''}
            </div>
          </div>
        </div>
        ${(kids[c.id]||[]).map(k=>row(k,depth+1)).join('')}
      </div>`;
  }

  listEl.innerHTML = roots.map(c=>row(c)).join('');

  listEl.querySelectorAll('.cw-hl').forEach(el => { el.onclick = () => showPublicProfileModal(el.dataset.uid); });
  listEl.querySelectorAll('.cw-reply').forEach(btn => { btn.onclick = () => onReply(btn.dataset.cid, btn.dataset.alias); });
  listEl.querySelectorAll('.cw-cdel').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm('Delete?')) return;
      await (isAdm ? adminDeleteComment(btn.dataset.pid, btn.dataset.cid) : deleteComment(btn.dataset.pid, btn.dataset.cid));
      btn.closest('.cw-ci').style.opacity='0.3';
    };
  });
  listEl.querySelectorAll('.cw-cthwip').forEach(btn => {
    btn.onclick = async () => {
      if (!uid) return;
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        const result = await toggleCommentVote(btn.dataset.pid, btn.dataset.cid, uid, 'up');
        if (result) {
          const isNowThwipped = result.thwipped;
          btn.style.background = isNowThwipped ? 'var(--red)' : 'var(--white)';
          btn.style.color      = isNowThwipped ? '#fff' : 'var(--ink)';
          btn.textContent      = `▲ ${result.thwips}`;
        }
      } finally {
        btn.disabled = false;
      }
    };
  });

}
// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC HERO DOSSIER
// ─────────────────────────────────────────────────────────────────────────────

export async function showPublicProfileModal(targetUid) {
  if (!targetUid) return;
  const currentUser = getCurrentUser();
  const isSelf      = currentUser?.uid === targetUid;

  document.getElementById('cw-profile-ov')?.remove();
  const ov = document.createElement('div');
  ov.id = 'cw-profile-ov';
  ov.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:9950;display:flex;flex-direction:column;justify-content:flex-end;`;
  ov.innerHTML = `
    <div style="background:var(--paper);border-top:4px solid var(--ink);border-radius:12px 12px 0 0;max-height:90vh;height:90vh;display:flex;flex-direction:column;overflow:hidden;">
      <div style="padding:10px 14px;border-bottom:2px solid var(--ink);display:flex;align-items:center;flex-shrink:0;">
        <div class="font-bangers" style="font-size:1rem;letter-spacing:0.06em;flex:1;">🦸 HERO DOSSIER</div>
        <button id="cw-prof-close" style="background:none;border:none;font-size:1.1rem;cursor:pointer;">✕</button>
      </div>
      <div id="cw-prof-body" style="flex:1;overflow-y:auto;padding:14px 12px;">
        <div class="font-comic" style="text-align:center;padding:32px;color:var(--ink-mid);font-weight:700;">⏳ Loading…</div>
      </div>
    </div>`;
  document.body.appendChild(ov);
  ov.querySelector('#cw-prof-close').onclick = () => ov.remove();
  ov.addEventListener('click', e => { if (e.target === ov) ov.remove(); });

  const body = ov.querySelector('#cw-prof-body');

  // Fetch — works for both signed-in and anonymous users.
  // fetchPublicHeroProfile only reads a single users doc (should be public-readable).
  // fetchUserPosts reads posts (should be public-readable).
  // fetchUserComments reads user_comments — may be auth-gated; gracefully falls back to [].
  let profile, posts, comments;
  try {
    if (!showPublicProfileModal._c) showPublicProfileModal._c = new Map();
    const _pc  = showPublicProfileModal._c;
    const _hit = _pc.get(targetUid);
    const _ok  = _hit && (Date.now() - _hit.t < 300000); // 5 min TTL
    if (_ok) {
      ({ profile, posts, comments } = _hit);
    } else {
      [profile, posts] = await Promise.all([
        fetchPublicHeroProfile(targetUid),
        fetchUserPosts(targetUid),
      ]);
      // Comments may fail for unsigned users — degrade gracefully
      try { comments = await fetchUserComments(targetUid); } catch (_) { comments = []; }
      if (profile) _pc.set(targetUid, { profile, posts, comments, t: Date.now() });
    }
  } catch (e) {
    console.error('[SPIDER-WEB] profile error:', e);
    body.innerHTML = `<div class="font-comic" style="text-align:center;padding:32px;color:var(--red);font-weight:700;">⚠️ Couldn't load this hero's data.<br><span style="font-size:0.7rem;color:var(--ink-mid);">Try again or sign in.</span></div>`;
    return;
  }

  if (!profile) {
    body.innerHTML = `<div class="font-comic" style="text-align:center;padding:32px;color:var(--ink-mid);font-weight:700;">Hero not found!</div>`;
    return;
  }

  // ── Smart badges ──
  // Based on actual contribution behavior, not just raw counts
  const rep      = profile.spiderRep || 0;
  const tipPosts = posts.filter(p => p.tag === 'tip').length;
  const notePosts = posts.filter(p => p.tag === 'notes').length;
  const maxVotes = posts.reduce((m, p) => Math.max(m, (p.thwips || p.upvotes || 0)), 0);

  const badges = [];
  if (isAdminEmail(profile.email || ''))              badges.push('👑 Peter-Admin');
  if (profile.email?.endsWith('@bmu.edu.in'))         badges.push('🎓 BMU Verified');
  if (rep >= 50)                                       badges.push('🏆 Spider-Verse Legend');
  else if (rep >= 10)                                  badges.push('⚡ Web Warrior');
  if (maxVotes >= 10)                                  badges.push('🔥 Hot Shot');
  if (tipPosts >= 3)                                   badges.push('💡 Tip-Slinger');
  if (notePosts >= 3 || (posts.length >= 5 && (tipPosts + notePosts) >= 2)) badges.push('📜 Master Weaver');
  if (comments.length >= 10)                           badges.push('💬 Web-Line Pro');

  const ava      = av(profile.avatarId || 'peter');
  const joinDate = profile.createdAt?.toDate
    ? profile.createdAt.toDate().toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : '';

  body.innerHTML = `
    <!-- Hero header — compact -->
    <div style="display:flex;align-items:center;gap:12px;padding-bottom:12px;border-bottom:2px solid var(--ink);margin-bottom:12px;">
      <div style="font-size:2.6rem;flex-shrink:0;">${ava}</div>
      <div style="flex:1;min-width:0;">
        <div class="font-bangers" style="font-size:1.15rem;letter-spacing:0.05em;line-height:1.1;">${escHtml(profile.heroAlias || 'Unknown Hero')}</div>
        <div class="font-comic" style="font-size:0.62rem;font-weight:700;color:var(--ink-mid);margin-top:2px;">
          ${profile.batch ? 'Batch ' + profile.batch + (profile.branch ? ' · ' + profile.branch : '') : (profile.branch || '')}
          ${joinDate ? ' · Joined ' + joinDate : ''}
        </div>
        ${profile.statusText ? `<div class="font-comic" style="font-size:0.62rem;color:var(--ink-mid);font-style:italic;margin-top:2px;">"${escHtml(profile.statusText)}"</div>` : ''}
      </div>
      <!-- Thwips score — small pill -->
      <div style="flex-shrink:0;text-align:center;background:var(--yellow);border:2px solid var(--ink);border-radius:6px;padding:4px 10px;box-shadow:2px 2px 0 var(--ink);">
        <div class="font-bangers" style="font-size:0.95rem;letter-spacing:0.05em;">▲ ${rep}</div>
        <div class="font-comic" style="font-size:0.48rem;font-weight:700;color:var(--ink-mid);">THWIPS</div>
      </div>
    </div>

    <!-- Badges row -->
    ${badges.length ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:12px;">${badges.map(b => `<span style="font-family:'Bangers',cursive;font-size:0.55rem;letter-spacing:0.06em;background:var(--ink);color:var(--yellow);padding:2px 8px;border-radius:4px;">${b}</span>`).join('')}</div>` : ''}

    <!-- Tabs -->
    <div style="display:flex;border-bottom:2px solid var(--ink);margin-bottom:10px;">
      ${['dispatches','replies','about'].map((t,i) => `<button class="cw-ptab" data-tab="${t}" style="flex:1;padding:7px 4px;font-family:'Bangers',cursive;font-size:0.7rem;letter-spacing:0.06em;background:${i===0?'var(--ink)':'var(--paper)'};color:${i===0?'var(--yellow)':'var(--ink)'};border:none;${i<2?'border-right:2px solid var(--ink);':''}cursor:pointer;">${['📜 POSTS','💬 REPLIES','ℹ️ ABOUT'][i]}</button>`).join('')}
    </div>
    <div id="cw-ptab-content">${_profileTabContent('dispatches', posts, comments, profile)}</div>`;

  body.querySelectorAll('.cw-ptab').forEach(tab => {
    tab.onclick = () => {
      body.querySelectorAll('.cw-ptab').forEach(t => {
        const a = t.dataset.tab === tab.dataset.tab;
        t.style.background = a ? 'var(--ink)' : 'var(--paper)';
        t.style.color      = a ? 'var(--yellow)' : 'var(--ink)';
      });
      body.querySelector('#cw-ptab-content').innerHTML = _profileTabContent(tab.dataset.tab, posts, comments, profile);
    };
  });
}

function _profileTabContent(tab, posts, comments, profile) {
  if (tab === 'dispatches') {
    if (!posts.length) return `<div class="font-comic" style="text-align:center;padding:16px;color:var(--ink-mid);font-weight:700;">No posts yet!</div>`;
    return posts.map(p => `<div class="panel panel-paper" style="padding:9px 11px;margin-bottom:7px;">
      <div class="font-bangers" style="font-size:0.88rem;letter-spacing:0.04em;">${escHtml(p.title)}</div>
      <div class="font-comic" style="font-size:0.62rem;color:var(--ink-mid);font-weight:700;margin-top:2px;">▲ ${(p.thwips||p.upvotes||0)} • 💬 ${p.commentCount||0} • ${relativeTime(p.createdAt)}</div>
    </div>`).join('');
  }
  if (tab === 'replies') {
    if (!comments.length) return `<div class="font-comic" style="text-align:center;padding:16px;color:var(--ink-mid);font-weight:700;">No replies yet!</div>`;
    return comments.map(c => `<div class="panel panel-paper" style="padding:9px 11px;margin-bottom:7px;">
      <div class="font-comic" style="font-size:0.76rem;font-weight:700;">${escHtml((c.body||'').slice(0,120))}${(c.body||'').length>120?'…':''}</div>
      <div class="font-comic" style="font-size:0.58rem;color:var(--ink-mid);font-weight:700;margin-top:2px;">${relativeTime(c.createdAt)}</div>
    </div>`).join('');
  }
  // About tab — bio + details
  return `<div style="padding:4px 0;">
    ${profile.bio ? `<div class="font-comic" style="font-size:0.78rem;font-weight:700;line-height:1.6;margin-bottom:10px;padding:10px;background:var(--white);border:2px solid var(--ink);border-radius:5px;">${escHtml(profile.bio)}</div>` : ''}
    <div class="font-comic" style="font-size:0.72rem;color:var(--ink-mid);font-weight:700;display:flex;flex-direction:column;gap:5px;">
      ${profile.batch ? `<div>🎓 Batch ${escHtml(profile.batch)}${profile.branch ? ' — ' + escHtml(profile.branch) : ''}</div>` : ''}
      ${profile.statusText ? `<div>💬 "${escHtml(profile.statusText)}"</div>` : ''}
      <div>📜 ${posts.length} post${posts.length!==1?'s':''} · 💬 ${comments.length} repl${comments.length!==1?'ies':'y'}</div>
    </div>
  </div>`;
}

// ─────────────────────────────────────────────────────────────────────────────
// SPIDER-COMMS DRAWER

// ─────────────────────────────────────────────────────────────────────────────

export function showSpiderCommsDrawer() {
  const user = getCurrentUser();
  if (!user) return showSignInNudge();
  const profile = getCurrentProfile();

  document.getElementById('cw-comms-ov')?.remove();
  const ov = document.createElement('div');
  ov.id = 'cw-comms-ov';
  ov.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:9920;display:flex;flex-direction:column;justify-content:flex-end;`;
  ov.innerHTML = `
    <div style="background:var(--paper);border-top:4px solid var(--ink);border-radius:12px 12px 0 0;max-height:90vh;height:90vh;display:flex;flex-direction:column;overflow:hidden;">
      <div style="padding:10px 14px;border-bottom:2px solid var(--ink);display:flex;align-items:center;flex-shrink:0;">
        <div class="font-bangers" style="font-size:1rem;letter-spacing:0.06em;flex:1;">🕸️ WEB-LOUNGE</div>
        <button id="cw-comms-close" style="background:none;border:none;font-size:1.1rem;cursor:pointer;">✕</button>
      </div>
      <div id="cw-comms-body" style="flex:1;display:flex;flex-direction:column;overflow:hidden;"></div>
    </div>`;
  document.body.appendChild(ov);

  const cleanup = () => { if (_loungeUnsub) { _loungeUnsub(); _loungeUnsub = null; } };
  ov.querySelector('#cw-comms-close').onclick = () => { cleanup(); ov.remove(); };
  ov.addEventListener('click', e => { if (e.target === ov) { cleanup(); ov.remove(); } });

  _showLoungeTab(ov, user, profile);
}



function _showLoungeTab(ov, user, profile) {
  const body = ov.querySelector('#cw-comms-body');
  body.innerHTML = `
    <div id="cw-lounge-msgs" style="flex:1;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:5px;background:var(--white);"></div>
    <div style="padding:8px 12px;border-top:2px solid var(--ink);display:flex;gap:6px;flex-shrink:0;background:var(--paper);">
      <textarea id="cw-lounge-inp" placeholder="Broadcast to the Spider-Web…" style="flex:1;padding:7px 10px;resize:none;height:44px;border:2px solid var(--ink);border-radius:5px;font-family:'Comic Neue',cursive;font-weight:700;font-size:0.8rem;box-shadow:2px 2px 0 var(--ink);outline:none;"></textarea>
      <button id="cw-lounge-send" style="font-family:'Bangers',cursive;font-size:0.8rem;letter-spacing:0.06em;background:#1565C0;color:#fff;border:2px solid var(--ink);border-radius:5px;padding:8px 12px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);">SEND</button>
    </div>`;

  const msgsEl = body.querySelector('#cw-lounge-msgs');
  if (_loungeUnsub) _loungeUnsub();
  _loungeUnsub = listenToLounge(msgs => {
    msgsEl.innerHTML = msgs.map(m => {
      const isOwn = m.uid===user.uid;
      return `<div style="display:flex;${isOwn?'flex-direction:row-reverse;':''};align-items:flex-end;gap:4px;max-width:85%;align-self:${isOwn?'flex-end':'flex-start'};">
        ${!isOwn?`<span style="font-size:0.82rem;flex-shrink:0;">${av(m.avatarId)}</span>`:''}
        <div>
          ${!isOwn?`<div class="font-bangers" style="font-size:0.6rem;letter-spacing:0.04em;color:var(--ink-mid);margin-bottom:2px;">${escHtml(m.heroAlias||'Hero')}</div>`:''}
          <div style="padding:6px 10px;border:2px solid var(--ink);border-radius:${isOwn?'10px 10px 3px 10px':'10px 10px 10px 3px'};background:${isOwn?'#1565C0':'var(--paper)'};color:${isOwn?'#fff':'var(--ink)'};box-shadow:2px 2px 0 var(--ink);font-family:'Comic Neue',cursive;font-weight:700;font-size:0.78rem;word-break:break-word;max-width:200px;">${escHtml(m.text)}</div>
          <div class="font-comic" style="font-size:0.5rem;color:var(--ink-mid);margin-top:2px;text-align:${isOwn?'right':'left'};">${relativeTime(m.createdAt)}</div>
        </div>
      </div>`;
    }).join('');
    msgsEl.scrollTop = msgsEl.scrollHeight;
  });

  const sendBtn = body.querySelector('#cw-lounge-send');
  const inp     = body.querySelector('#cw-lounge-inp');
  sendBtn.onclick = async () => {
    const text = inp.value.trim(); if (!text) return;
    inp.value='';
    await sendLoungeMessage({ uid: user.uid, heroAlias: profile?.heroAlias||'Hero', avatarId: profile?.avatarId||'peter', text });
  };
  inp.addEventListener('keydown', e => { if (e.key==='Enter'&&!e.shiftKey) { e.preventDefault(); sendBtn.click(); } });
}
// ─────────────────────────────────────────────────────────────────────────────
// ADMIN HQ  (minimal, clean)
// ─────────────────────────────────────────────────────────────────────────────

async function _showAdminHQ() {
  const user = getCurrentUser();
  if (!isAdmin(user)) return;

  document.getElementById('cw-adminhq')?.remove();
  const ov = document.createElement('div');
  ov.id = 'cw-adminhq';
  ov.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:9990;display:flex;flex-direction:column;justify-content:flex-end;`;
  ov.innerHTML = `
    <div style="background:var(--paper);border-top:4px solid var(--yellow);border-radius:12px 12px 0 0;max-height:92vh;height:92vh;display:flex;flex-direction:column;overflow:hidden;">
      <div style="padding:10px 14px;border-bottom:3px solid var(--yellow);background:var(--ink);display:flex;align-items:center;flex-shrink:0;">
        <div class="font-bangers" style="font-size:1rem;letter-spacing:0.06em;flex:1;color:var(--yellow);">👑 ADMIN HQ — PETER'S COMMAND CENTER</div>
        <button id="cw-hq-close" style="background:none;border:none;font-size:1.1rem;cursor:pointer;color:var(--yellow);">✕</button>
      </div>
      <div style="display:flex;border-bottom:2px solid var(--yellow);background:var(--ink);flex-shrink:0;">
        ${[['radar','📡 RADAR'],['alerts','🚨 ALERTS'],['apps','🛡️ APPS']].map((t,i)=>`<button class="cw-hq-tab" data-tab="${t[0]}" style="flex:1;padding:8px 4px;font-family:'Bangers',cursive;font-size:0.68rem;letter-spacing:0.05em;background:${i===0?'var(--yellow)':'var(--ink)'};color:${i===0?'var(--ink)':'var(--yellow)'};border:none;${i<2?'border-right:1px solid var(--yellow);':''}cursor:pointer;">${t[1]}</button>`).join('')}
      </div>
      <div id="cw-hq-body" style="flex:1;overflow-y:auto;padding:12px;"></div>
    </div>`;
  document.body.appendChild(ov);

  ov.querySelector('#cw-hq-close').onclick = () => ov.remove();
  ov.addEventListener('click', e => { if (e.target===ov) ov.remove(); });

  const bodyEl = ov.querySelector('#cw-hq-body');

  ov.querySelectorAll('.cw-hq-tab').forEach(tab => {
    tab.onclick = () => {
      ov.querySelectorAll('.cw-hq-tab').forEach(t => {
        const a = t.dataset.tab===tab.dataset.tab;
        t.style.background = a?'var(--yellow)':'var(--ink)';
        t.style.color      = a?'var(--ink)':'var(--yellow)';
      });
      _loadHQTab(tab.dataset.tab, bodyEl);
    };
  });

  _loadHQTab('radar', bodyEl);
}

async function _loadHQTab(tabId, bodyEl) {
  bodyEl.innerHTML = `<div class="font-comic" style="text-align:center;padding:20px;color:var(--ink-mid);font-weight:700;">Loading…</div>`;
  try {
    if (tabId==='radar')  await _hqRadar(bodyEl);
    if (tabId==='alerts') await _hqAlerts(bodyEl);
    if (tabId==='apps')   await _hqApps(bodyEl);
  } catch(e) {
    bodyEl.innerHTML = `<div class="font-comic" style="color:var(--red);padding:14px;font-weight:700;">⚠️ Error: ${escHtml(String(e))}<br><br><b>You may need to update Firestore Security Rules.</b><br>See the Rules card below for what to paste.</div>`;
  }
}

async function _hqRadar(bodyEl) {
  const lounge = await fetchLoungeAuditAdmin();
  bodyEl.innerHTML = `
    <div class="font-bangers" style="font-size:0.95rem;letter-spacing:0.06em;margin-bottom:8px;">🕸️ WEB-LOUNGE AUDIT (Last 30)</div>
    <div style="border:2px solid var(--ink);border-radius:5px;overflow:hidden;">
      ${lounge.slice(0,30).map(m=>`<div style="display:flex;align-items:flex-start;gap:5px;padding:6px 9px;border-bottom:1px solid var(--ink);">
        <span style="font-size:0.8rem;flex-shrink:0;">${av(m.avatarId)}</span>
        <div style="flex:1;"><span class="font-bangers" style="font-size:0.68rem;">${escHtml(m.heroAlias||'?')}</span> <span class="font-comic" style="font-size:0.55rem;color:var(--ink-mid);font-weight:700;">${relativeTime(m.createdAt)}</span><div class="font-comic" style="font-size:0.72rem;font-weight:700;margin-top:2px;">${escHtml(m.text)}</div></div>
        <button class="cw-del-lounge" data-mid="${m.id}" style="background:none;border:none;cursor:pointer;font-size:0.7rem;opacity:0.4;">🗑️</button>
      </div>`).join('') || '<div class="font-comic" style="padding:12px;text-align:center;color:var(--ink-mid);font-weight:700;">Lounge is empty.</div>'}
    </div>`;

  bodyEl.querySelectorAll('.cw-del-lounge').forEach(btn => {
    btn.onclick = async () => { if (!confirm('Delete?')) return; await deleteLoungeMessageAdmin(btn.dataset.mid); btn.closest('div[style*="border-bottom"]').style.opacity='0.3'; };
  });
}


async function _hqAlerts(bodyEl) {
  const reports = await fetchReports();
  if (!reports.length) {
    bodyEl.innerHTML = `<div style="text-align:center;padding:32px;"><div style="font-size:2rem;margin-bottom:8px;">✅</div><div class="font-bangers" style="font-size:0.9rem;letter-spacing:0.06em;color:var(--ink-mid);">NO PENDING ALERTS</div></div>`;
    return;
  }
  bodyEl.innerHTML = `
    <div class="font-bangers" style="font-size:0.95rem;letter-spacing:0.06em;margin-bottom:8px;">🚨 ALERT QUEUE (${reports.length})</div>
    ${reports.map(r=>`<div style="padding:9px;border:2px solid var(--ink);border-radius:5px;margin-bottom:7px;background:var(--white);box-shadow:2px 2px 0 var(--ink);">
      <div class="font-bangers" style="font-size:0.76rem;letter-spacing:0.04em;">${escHtml(r.reason||'No reason')}</div>
      <div class="font-comic" style="font-size:0.6rem;font-weight:700;color:var(--ink-mid);">${(r.targetType||'').toUpperCase()} • ${escHtml(r.targetAlias||'?')} • ${relativeTime(r.createdAt)}</div>
      <div style="display:flex;gap:5px;margin-top:6px;">
        <button class="cw-resolve" data-rid="${r.id}" data-action="dismissed" style="font-family:'Bangers',cursive;font-size:0.7rem;letter-spacing:0.05em;background:var(--paper);color:var(--ink);border:2px solid var(--ink);border-radius:4px;padding:4px 9px;cursor:pointer;">✅ DISMISS</button>
        <button class="cw-resolve" data-rid="${r.id}" data-action="resolved" data-pid="${r.postId||''}" data-tt="${r.targetType}" data-tid="${r.targetId}" style="font-family:'Bangers',cursive;font-size:0.7rem;letter-spacing:0.05em;background:var(--red);color:#fff;border:2px solid var(--ink);border-radius:4px;padding:4px 9px;cursor:pointer;">🗑️ PURGE</button>
      </div>
    </div>`).join('')}`;

  bodyEl.querySelectorAll('.cw-resolve').forEach(btn => {
    btn.onclick = async () => {
      if (btn.dataset.action==='resolved') {
        if (!confirm('Purge this content?')) return;
        if (btn.dataset.tt==='post') await adminDeletePost(btn.dataset.tid);
        if (btn.dataset.tt==='comment'&&btn.dataset.pid) await adminDeleteComment(btn.dataset.pid, btn.dataset.tid);
      }
      await resolveReport(btn.dataset.rid, btn.dataset.action);
      btn.closest('div[style*="border"]').style.opacity='0.3';
    };
  });
}

async function _hqApps(bodyEl) {
  const apps = await fetchModApplications();
  if (!apps.length) {
    bodyEl.innerHTML = `<div style="text-align:center;padding:32px;"><div style="font-size:2rem;margin-bottom:8px;">🛡️</div><div class="font-bangers" style="font-size:0.9rem;letter-spacing:0.06em;color:var(--ink-mid);">NO APPLICATIONS</div></div>`;
    return;
  }
  bodyEl.innerHTML = `
    <div class="font-bangers" style="font-size:0.95rem;letter-spacing:0.06em;margin-bottom:8px;">🛡️ WEB-GUARDIAN APPLICATIONS (${apps.length})</div>
    ${apps.map(a=>`<div style="padding:9px;border:2px solid var(--ink);border-radius:5px;margin-bottom:7px;background:var(--white);box-shadow:2px 2px 0 var(--ink);">
      <div class="font-bangers" style="font-size:0.78rem;letter-spacing:0.04em;">${escHtml(a.heroAlias||'?')} <span class="font-comic" style="font-size:0.6rem;color:var(--ink-mid);font-weight:700;">${escHtml(a.email||'')}</span></div>
      <div class="font-comic" style="font-size:0.72rem;font-weight:700;line-height:1.5;margin:4px 0 6px;">"${escHtml(a.reason||'')}"</div>
      <div style="display:flex;gap:5px;">
        <button class="cw-resp" data-uid="${a.uid}" data-s="approved" style="font-family:'Bangers',cursive;font-size:0.7rem;letter-spacing:0.05em;background:#1565C0;color:#fff;border:2px solid var(--ink);border-radius:4px;padding:4px 9px;cursor:pointer;">✅ APPROVE</button>
        <button class="cw-resp" data-uid="${a.uid}" data-s="rejected" style="font-family:'Bangers',cursive;font-size:0.7rem;letter-spacing:0.05em;background:var(--red);color:#fff;border:2px solid var(--ink);border-radius:4px;padding:4px 9px;cursor:pointer;">❌ REJECT</button>
      </div>
    </div>`).join('')}`;

  bodyEl.querySelectorAll('.cw-resp').forEach(btn => {
    btn.onclick = async () => { await respondModApplication(btn.dataset.uid, btn.dataset.s); btn.closest('div[style*="border"]').style.opacity='0.3'; };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// REPORT MODAL
// ─────────────────────────────────────────────────────────────────────────────

function _showReportModal({ postId, targetType, targetAlias }) {
  const user = getCurrentUser(); if (!user) return;
  document.getElementById('cw-report')?.remove();
  const ov = document.createElement('div');
  ov.id = 'cw-report';
  ov.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;`;
  ov.innerHTML = `
    <div style="background:var(--paper);border:3px solid var(--ink);border-radius:8px;padding:16px;max-width:340px;width:100%;box-shadow:4px 4px 0 var(--ink);">
      <div class="font-bangers" style="font-size:1rem;letter-spacing:0.06em;margin-bottom:10px;">🚨 REPORT DISPATCH</div>
      ${['📢 Spam','⚠️ Harassment / Abuse','🔞 Inappropriate Content','❌ Misinformation','📋 Academic Dishonesty','📝 Other'].map(r=>`<label style="display:flex;align-items:center;gap:7px;padding:6px;border:2px solid var(--ink);border-radius:4px;margin-bottom:5px;cursor:pointer;font-family:'Comic Neue',cursive;font-weight:700;font-size:0.76rem;"><input type="radio" name="rr" value="${r}" style="accent-color:var(--red);">${r}</label>`).join('')}
      <div style="display:flex;gap:7px;margin-top:10px;">
        <button id="cw-report-cancel" style="flex:1;padding:9px;font-family:'Bangers',cursive;font-size:0.85rem;letter-spacing:0.06em;background:var(--paper);color:var(--ink);border:2px solid var(--ink);border-radius:5px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);">CANCEL</button>
        <button id="cw-report-sub" style="flex:1;padding:9px;font-family:'Bangers',cursive;font-size:0.85rem;letter-spacing:0.06em;background:var(--red);color:#fff;border:2px solid var(--ink);border-radius:5px;cursor:pointer;box-shadow:2px 2px 0 var(--ink);">🚨 REPORT</button>
      </div>
    </div>`;
  document.body.appendChild(ov);
  ov.querySelector('#cw-report-cancel').onclick = () => ov.remove();
  ov.addEventListener('click', e => { if (e.target===ov) ov.remove(); });
  ov.querySelector('#cw-report-sub').onclick = async () => {
    const sel = ov.querySelector('input[name="rr"]:checked'); if (!sel) return;
    await reportContent({ reporterUid: user.uid, targetType, targetId: postId, postId, reason: sel.value, targetAlias: targetAlias||'' });
    ov.remove();
    try { renderToast('Report sent!', 'Admin HQ has been notified.', '🚨', 3000); } catch(_) {}
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────────────────────────────────────

function showSignInNudge() {
  const el = document.createElement('div');
  el.style.cssText = `position:fixed;bottom:80px;left:50%;transform:translateX(-50%);background:var(--ink);color:var(--yellow);font-family:'Bangers',cursive;font-size:0.88rem;letter-spacing:0.06em;padding:10px 18px;border-radius:6px;border:2px solid var(--yellow);box-shadow:3px 3px 0 rgba(0,0,0,0.4);z-index:99999;transition:opacity 0.4s;`;
  el.textContent = '🕷️ Sign in to engage with the Spider-Web!';
  document.body.appendChild(el);
  setTimeout(() => { el.style.opacity='0'; setTimeout(()=>el.remove(),400); }, 2500);
}

function escHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;');
}

/**
 * linkify(rawText)
 * Takes RAW (un-escaped) text, escapes non-URL segments, wraps URLs in <a>.
 * Safe from XSS — escapes everything that isn't a valid http/https URL.
 */
function linkify(rawText) {
  if (!rawText) return '';
  // Split on URLs, escape non-URL parts, wrap URLs in <a>
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = String(rawText).split(urlRegex);
  return parts.map((part, i) => {
    if (i % 2 === 1) {
      // This is a URL match — strip trailing punctuation that isn't part of the URL
      const clean = part.replace(/[.,;:!?)]+$/, '');
      const trail = part.slice(clean.length);
      return `<a href="${escHtml(clean)}" target="_blank" rel="noopener noreferrer" style="color:#1565C0;text-decoration:underline;word-break:break-all;" onclick="event.stopPropagation()">${escHtml(clean)}</a>${escHtml(trail)}`;
    }
    return escHtml(part);
  }).join('');
}
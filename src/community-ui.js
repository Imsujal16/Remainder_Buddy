/**
 * community-ui.js — Spider-Web Community Feed UI (Phase 3)
 *
 * Renders: Feed, Post Cards, Compose Modal, Comment Bottom Sheet
 * Imported and mounted by dashboard.js when COMMUNITY tab is active.
 */

import {
  fetchPosts, createPost, toggleUpvote, deletePost,
  fetchComments, addComment, deleteComment,
  TAGS, TAG_COLORS, driveThumbUrl, relativeTime,
} from './community.js';
import { getCurrentUser, getCurrentProfile, isSignedIn } from './auth.js';
import { renderToast } from './notifications.js';

// ── Module state ──────────────────────────────────────────────────────────────
let _feedState = {
  tag:     'all',
  batch:   'all',
  posts:   [],
  lastDoc: null,
  hasMore: true,
  loading: false,
};

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC: Mount the community feed inside a container element
// ─────────────────────────────────────────────────────────────────────────────

export async function mountCommunityFeed(container) {
  // Reset state on every mount
  _feedState = { tag: 'all', batch: 'all', posts: [], lastDoc: null, hasMore: true, loading: false };

  container.innerHTML = renderFeedShell();
  wireFeedEvents(container);
  await loadPosts(container, true);
}

// ─────────────────────────────────────────────────────────────────────────────
// SHELL HTML
// ─────────────────────────────────────────────────────────────────────────────

function renderFeedShell() {
  const tagBar = TAGS.map(t => `
    <button class="comm-tag-btn ${t.id === 'all' ? 'active' : ''}"
            data-tag="${t.id}"
            style="
              font-family:'Bangers',cursive;font-size:0.65rem;letter-spacing:0.06em;
              padding:5px 9px;border:2px solid var(--ink);border-radius:4px;
              cursor:pointer;white-space:nowrap;
              background:${t.id === 'all' ? 'var(--ink)' : 'var(--white)'};
              color:${t.id === 'all' ? 'var(--white)' : 'var(--ink)'};
              box-shadow:2px 2px 0 var(--ink);
              transition:transform 0.1s,box-shadow 0.1s;
            ">
      ${t.icon} ${t.label}
    </button>
  `).join('');

  return `
    <div id="community-wrap" style="display:flex;flex-direction:column;min-height:100%;position:relative;">

      <!-- Header bar -->
      <div class="panel panel-paper" style="padding:12px 14px;border-bottom:var(--border-thick);">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <div>
            <div class="font-bangers" style="font-size:1.35rem;letter-spacing:0.06em;color:var(--ink);line-height:1;">
              🕸️ SPIDER-WEB
            </div>
            <div class="font-comic" style="font-size:0.7rem;color:var(--ink-mid);font-weight:700;">
              BMU College Community
            </div>
          </div>
          <button id="comm-compose-btn" style="
            font-family:'Bangers',cursive;font-size:1rem;letter-spacing:0.06em;
            background:var(--red);color:var(--white);
            border:3px solid var(--ink);border-radius:6px;
            padding:8px 14px;cursor:pointer;
            box-shadow:3px 3px 0 var(--ink);
            transition:transform 0.1s,box-shadow 0.1s;
          ">✏️ POST</button>
        </div>

        <!-- Tag filter -->
        <div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:2px;scrollbar-width:none;">
          ${tagBar}
        </div>
      </div>

      <!-- Feed list -->
      <div id="comm-feed-list" style="display:flex;flex-direction:column;gap:var(--panel-gap);padding:var(--panel-gap);background:var(--ink);">
        <div id="comm-loading" style="text-align:center;padding:32px;background:var(--paper);">
          <div class="font-bangers" style="font-size:1.1rem;letter-spacing:0.06em;color:var(--ink-mid);">
            ⏳ LOADING THE WEB…
          </div>
        </div>
      </div>

      <!-- Load more -->
      <div id="comm-load-more-wrap" style="padding:10px;background:var(--ink);display:none;">
        <button id="comm-load-more" style="
          width:100%;padding:11px;
          font-family:'Bangers',cursive;font-size:1rem;letter-spacing:0.08em;
          background:var(--paper);color:var(--ink);
          border:3px solid var(--ink);border-radius:6px;
          box-shadow:3px 3px 0 var(--ink);cursor:pointer;
        ">⬇️ LOAD MORE POSTS</button>
      </div>

    </div>
  `;
}

// ─────────────────────────────────────────────────────────────────────────────
// POST CARD
// ─────────────────────────────────────────────────────────────────────────────

function renderPostCard(post, currentUid) {
  const tagCfg   = TAGS.find(t => t.id === post.tag) || TAGS[0];
  const tagColor = TAG_COLORS[post.tag] || { bg: '#111', text: '#fff' };
  const upvoted  = currentUid && (post.upvotedBy || []).includes(currentUid);
  const thumb    = driveThumbUrl(post.imageUrl);
  const isOwn    = currentUid && post.uid === currentUid;

  return `
    <div class="comm-post-card panel panel-paper" data-post-id="${post.id}"
         style="padding:14px;position:relative;overflow:hidden;">

      <!-- Action lines texture -->
      <div style="position:absolute;inset:0;opacity:0.03;" class="action-lines"></div>

      <!-- Top row: alias + batch + time -->
      <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;flex-wrap:wrap;position:relative;z-index:1;">
        <span class="font-bangers" style="font-size:0.8rem;letter-spacing:0.04em;color:var(--ink);">
          🦸 ${escHtml(post.heroAlias || 'Hero')}
        </span>
        ${post.batch && post.batch !== 'all' ? `
          <span style="
            font-family:'Bangers',cursive;font-size:0.55rem;letter-spacing:0.1em;
            background:var(--blue-mid);color:#fff;
            padding:2px 6px;border:1.5px solid var(--ink);border-radius:3px;
          ">BATCH ${post.batch}</span>
        ` : ''}
        <span style="
          font-family:'Bangers',cursive;font-size:0.55rem;letter-spacing:0.1em;
          background:${tagColor.bg};color:${tagColor.text};
          padding:2px 6px;border:1.5px solid var(--ink);border-radius:3px;
        ">${tagCfg.icon} ${tagCfg.label}</span>
        <span class="font-comic" style="font-size:0.65rem;color:var(--ink-mid);font-weight:700;margin-left:auto;">
          ${relativeTime(post.createdAt)}
        </span>
        ${isOwn ? `
          <button class="comm-delete-post" data-post-id="${post.id}" title="Delete post" style="
            background:none;border:none;cursor:pointer;font-size:0.9rem;opacity:0.5;
            padding:2px 4px;
          ">🗑️</button>
        ` : ''}
      </div>

      <!-- Title -->
      <div class="font-bangers" style="font-size:1.05rem;letter-spacing:0.04em;color:var(--ink);line-height:1.2;margin-bottom:6px;position:relative;z-index:1;">
        ${escHtml(post.title)}
      </div>

      <!-- Body -->
      ${post.body ? `
        <div class="font-comic" style="font-size:0.8rem;font-weight:700;color:var(--ink-mid);line-height:1.6;margin-bottom:10px;position:relative;z-index:1;white-space:pre-line;">
          ${escHtml(post.body)}
        </div>
      ` : ''}

      <!-- Image preview -->
      ${thumb ? `
        <div style="margin-bottom:10px;border:2px solid var(--ink);border-radius:4px;overflow:hidden;max-height:200px;position:relative;z-index:1;">
          <img src="${thumb}" alt="Post image"
               style="width:100%;object-fit:cover;display:block;"
               loading="lazy"
               onerror="this.parentElement.style.display='none'">
        </div>
      ` : ''}

      <!-- Action row: upvote + comments -->
      <div style="display:flex;align-items:center;gap:8px;position:relative;z-index:1;">
        <button class="comm-upvote-btn" data-post-id="${post.id}"
                style="
                  display:flex;align-items:center;gap:5px;
                  font-family:'Bangers',cursive;font-size:0.85rem;letter-spacing:0.05em;
                  padding:5px 10px;
                  background:${upvoted ? 'var(--red)' : 'var(--white)'};
                  color:${upvoted ? '#fff' : 'var(--ink)'};
                  border:2px solid var(--ink);border-radius:4px;
                  box-shadow:2px 2px 0 var(--ink);cursor:pointer;
                  transition:transform 0.1s,box-shadow 0.1s;
                ">
          🔺 ${post.upvotes || 0}
        </button>

        <button class="comm-comment-btn" data-post-id="${post.id}"
                style="
                  display:flex;align-items:center;gap:5px;
                  font-family:'Bangers',cursive;font-size:0.85rem;letter-spacing:0.05em;
                  padding:5px 10px;
                  background:var(--white);color:var(--ink);
                  border:2px solid var(--ink);border-radius:4px;
                  box-shadow:2px 2px 0 var(--ink);cursor:pointer;
                  transition:transform 0.1s,box-shadow 0.1s;
                ">
          💬 ${post.commentCount || 0}
        </button>
      </div>
    </div>
  `;
}

// ─────────────────────────────────────────────────────────────────────────────
// LOAD POSTS
// ─────────────────────────────────────────────────────────────────────────────

async function loadPosts(container, fresh = false) {
  if (_feedState.loading) return;
  _feedState.loading = true;

  const feedList = container.querySelector('#comm-feed-list');
  if (!feedList) return;

  if (fresh) {
    _feedState.posts   = [];
    _feedState.lastDoc = null;
    _feedState.hasMore = true;
    feedList.innerHTML = `
      <div style="text-align:center;padding:32px;background:var(--paper);">
        <div class="font-bangers" style="font-size:1.1rem;letter-spacing:0.06em;color:var(--ink-mid);">⏳ LOADING THE WEB…</div>
      </div>`;
  }

  const { posts, lastDoc, hasMore } = await fetchPosts({
    tag:     _feedState.tag,
    batch:   _feedState.batch,
    lastDoc: _feedState.lastDoc,
  });

  _feedState.posts   = fresh ? posts : [..._feedState.posts, ...posts];
  _feedState.lastDoc = lastDoc;
  _feedState.hasMore = hasMore;
  _feedState.loading = false;

  const uid = getCurrentUser()?.uid || null;

  if (_feedState.posts.length === 0) {
    feedList.innerHTML = renderEmptyFeed();
  } else {
    if (fresh) {
      feedList.innerHTML = _feedState.posts.map(p => renderPostCard(p, uid)).join('');
    } else {
      // Append new cards
      posts.forEach(p => {
        feedList.insertAdjacentHTML('beforeend', renderPostCard(p, uid));
      });
    }
    wirePostCards(container);
  }

  // Load more button
  const loadMoreWrap = container.querySelector('#comm-load-more-wrap');
  if (loadMoreWrap) loadMoreWrap.style.display = hasMore ? 'block' : 'none';
}

function renderEmptyFeed() {
  return `
    <div class="panel panel-paper" style="padding:28px;text-align:center;">
      <div style="font-size:2.8rem;margin-bottom:8px;">🕸️</div>
      <div class="font-bangers" style="font-size:1.2rem;letter-spacing:0.06em;color:var(--ink);">NO POSTS YET!</div>
      <div class="font-comic" style="font-size:0.78rem;font-weight:700;color:var(--ink-mid);margin-top:6px;line-height:1.5;">
        Be the first to post in this category, hero! 🦸
      </div>
    </div>
  `;
}

// ─────────────────────────────────────────────────────────────────────────────
// WIRE EVENTS
// ─────────────────────────────────────────────────────────────────────────────

function wireFeedEvents(container) {
  // Tag filter buttons
  container.querySelectorAll('.comm-tag-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      container.querySelectorAll('.comm-tag-btn').forEach(b => {
        b.style.background = 'var(--white)';
        b.style.color      = 'var(--ink)';
        b.classList.remove('active');
      });
      btn.style.background = 'var(--ink)';
      btn.style.color      = 'var(--white)';
      btn.classList.add('active');
      _feedState.tag = btn.dataset.tag;
      await loadPosts(container, true);
    });
  });

  // Compose button
  container.querySelector('#comm-compose-btn')?.addEventListener('click', () => {
    if (!isSignedIn()) {
      showSignInNudge();
      return;
    }
    showComposeModal(async (postData) => {
      try {
        await createPost(postData);
        renderToast('Posted! 🕸️', 'Your post is live in the Web!', '✅', 3500);
        await loadPosts(container, true);
      } catch (e) {
        renderToast('Error!', 'Could not post — check your connection.', '❌', 4000);
      }
    });
  });

  // Load more
  container.querySelector('#comm-load-more')?.addEventListener('click', () => {
    loadPosts(container, false);
  });
}

function wirePostCards(container) {
  const uid = getCurrentUser()?.uid || null;

  // Upvote
  container.querySelectorAll('.comm-upvote-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!isSignedIn()) { showSignInNudge(); return; }
      const postId = btn.dataset.postId;
      btn.disabled = true;
      try {
        const result = await toggleUpvote(postId, uid);
        if (result) {
          btn.textContent = `🔺 ${result.upvotes}`;
          btn.style.background = result.upvoted ? 'var(--red)' : 'var(--white)';
          btn.style.color      = result.upvoted ? '#fff' : 'var(--ink)';
        }
      } catch(e) { console.warn('[COMMUNITY] upvote error:', e); }
      btn.disabled = false;
    });
  });

  // Comment
  container.querySelectorAll('.comm-comment-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const postId   = btn.dataset.postId;
      const postCard = container.querySelector(`.comm-post-card[data-post-id="${postId}"]`);
      const post     = _feedState.posts.find(p => p.id === postId);
      if (post) showCommentSheet(post, postCard, container);
    });
  });

  // Delete own post
  container.querySelectorAll('.comm-delete-post').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm('Delete this post? 🗑️')) return;
      try {
        await deletePost(btn.dataset.postId);
        _feedState.posts = _feedState.posts.filter(p => p.id !== btn.dataset.postId);
        const card = container.querySelector(`.comm-post-card[data-post-id="${btn.dataset.postId}"]`);
        if (card) {
          card.style.transition = 'opacity 0.3s';
          card.style.opacity    = '0';
          setTimeout(() => card.remove(), 300);
        }
        renderToast('Deleted! 🗑️', 'Post removed.', '✅', 2500);
      } catch(e) { renderToast('Error!', 'Could not delete.', '❌', 3000); }
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPOSE MODAL
// ─────────────────────────────────────────────────────────────────────────────

function showComposeModal(onSubmit) {
  if (document.getElementById('comm-compose-modal')) return;

  const profile = getCurrentProfile();
  const user    = getCurrentUser();

  const tagOptions = TAGS.filter(t => t.id !== 'all').map(t => `
    <option value="${t.id}">${t.icon} ${t.label}</option>
  `).join('');

  const modal = document.createElement('div');
  modal.id    = 'comm-compose-modal';
  modal.style.cssText = `
    position:fixed;inset:0;z-index:99997;
    background:rgba(0,0,0,0.65);
    display:flex;align-items:flex-end;justify-content:center;
  `;
  modal.innerHTML = `
    <div style="
      background:var(--paper);border:4px solid var(--ink);
      border-radius:12px 12px 0 0;
      width:100%;max-width:480px;
      padding:20px 16px 28px;
      box-shadow:0 -6px 0 var(--ink);
      max-height:90vh;overflow-y:auto;
    ">
      <!-- Handle -->
      <div style="width:40px;height:4px;background:#ccc;border-radius:2px;margin:0 auto 16px;"></div>

      <div class="font-bangers" style="font-size:1.4rem;letter-spacing:0.06em;color:var(--ink);margin-bottom:14px;">
        ✏️ NEW POST
      </div>

      <!-- Tag selector -->
      <div style="margin-bottom:10px;">
        <label class="font-bangers" style="font-size:0.8rem;letter-spacing:0.05em;display:block;margin-bottom:4px;">TAG</label>
        <select id="compose-tag" class="select-comic" style="font-size:0.9rem;">
          ${tagOptions}
        </select>
      </div>

      <!-- Title -->
      <div style="margin-bottom:10px;">
        <label class="font-bangers" style="font-size:0.8rem;letter-spacing:0.05em;display:block;margin-bottom:4px;">TITLE *</label>
        <input id="compose-title" type="text" maxlength="120"
          placeholder="What's happening, hero?"
          style="
            width:100%;padding:10px 12px;
            border:3px solid var(--ink);border-radius:6px;
            font-family:'Comic Neue',cursive;font-weight:700;font-size:0.95rem;
            box-shadow:3px 3px 0 var(--ink);box-sizing:border-box;outline:none;
          ">
      </div>

      <!-- Body -->
      <div style="margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <label class="font-bangers" style="font-size:0.8rem;letter-spacing:0.05em;">BODY <span style="opacity:0.5">(optional)</span></label>
          <span id="compose-char-count" class="font-comic" style="font-size:0.65rem;color:var(--ink-mid);font-weight:700;">0 / 5000</span>
        </div>
        <textarea id="compose-body" rows="6" maxlength="5000"
          placeholder="Add more details, announcements, notes, or context…"
          style="
            width:100%;padding:10px 12px;
            border:3px solid var(--ink);border-radius:6px;
            font-family:'Comic Neue',cursive;font-weight:700;font-size:0.9rem;
            box-shadow:3px 3px 0 var(--ink);box-sizing:border-box;outline:none;
            resize:vertical;min-height:110px;
          "></textarea>
      </div>

      <!-- Image URL -->
      <div style="margin-bottom:14px;">
        <label class="font-bangers" style="font-size:0.8rem;letter-spacing:0.05em;display:block;margin-bottom:4px;">
          🖼️ IMAGE URL <span style="opacity:0.5">(any public image link, optional)</span>
        </label>
        <input id="compose-image" type="url"
          placeholder="https://i.imgur.com/… or drive.google.com/…"
          style="
            width:100%;padding:10px 12px;
            border:3px solid var(--ink);border-radius:6px;
            font-family:'Comic Neue',cursive;font-weight:700;font-size:0.85rem;
            box-shadow:3px 3px 0 var(--ink);box-sizing:border-box;outline:none;
          ">
        <div class="font-comic" style="font-size:0.65rem;color:var(--ink-mid);font-weight:700;margin-top:4px;">
          📌 Works with Imgur, ImgBB, Google Drive, Discord CDN, or any direct image link
        </div>
      </div>

      <!-- Error -->
      <div id="compose-err" style="font-family:'Comic Neue',cursive;font-size:0.78rem;color:var(--red);font-weight:700;min-height:18px;margin-bottom:8px;"></div>

      <!-- Buttons -->
      <div style="display:flex;gap:8px;">
        <button id="compose-cancel" style="
          flex:1;padding:12px;background:var(--white);color:var(--ink);
          border:3px solid var(--ink);border-radius:6px;
          font-family:'Bangers',cursive;font-size:1rem;letter-spacing:0.06em;
          box-shadow:3px 3px 0 var(--ink);cursor:pointer;
        ">CANCEL</button>
        <button id="compose-submit" style="
          flex:2;padding:12px;background:var(--red);color:#fff;
          border:3px solid var(--ink);border-radius:6px;
          font-family:'Bangers',cursive;font-size:1.1rem;letter-spacing:0.08em;
          box-shadow:3px 3px 0 var(--ink);cursor:pointer;
          transition:transform 0.1s,box-shadow 0.1s;
        ">🕸️ POST IT!</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  const bodyEl = modal.querySelector('#compose-body');
  const countEl = modal.querySelector('#compose-char-count');
  if (bodyEl && countEl) {
    bodyEl.addEventListener('input', () => {
      countEl.textContent = `${bodyEl.value.length} / 5000`;
    });
  }

  modal.querySelector('#compose-cancel').addEventListener('click', () => modal.remove());
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });

  modal.querySelector('#compose-submit').addEventListener('click', async () => {
    const title   = modal.querySelector('#compose-title').value.trim();
    const body    = modal.querySelector('#compose-body').value.trim();
    const tag     = modal.querySelector('#compose-tag').value;
    const imgUrl  = modal.querySelector('#compose-image').value.trim();
    const errEl   = modal.querySelector('#compose-err');
    const btn     = modal.querySelector('#compose-submit');

    if (!title) {
      errEl.textContent = '⚠️ Title is required!';
      modal.querySelector('#compose-title').focus();
      return;
    }

    btn.disabled    = true;
    btn.textContent = '⏳ POSTING…';

    try {
      await onSubmit({
        uid:       user.uid,
        heroAlias: profile?.heroAlias || user.displayName || 'Anonymous Hero',
        batch:     profile?.batch     || 'all',
        tag, title, body,
        imageUrl:  imgUrl,
      });
      modal.remove();
    } catch(e) {
      errEl.textContent   = '⚠️ Post failed — please retry.';
      btn.disabled        = false;
      btn.textContent     = '🕸️ POST IT!';
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// COMMENT BOTTOM SHEET
// ─────────────────────────────────────────────────────────────────────────────

async function showCommentSheet(post, _postCard, container) {
  if (document.getElementById('comm-comment-sheet')) return;

  const uid     = getCurrentUser()?.uid   || null;
  const profile = getCurrentProfile();
  const user    = getCurrentUser();

  const sheet    = document.createElement('div');
  sheet.id       = 'comm-comment-sheet';
  sheet.style.cssText = `
    position:fixed;inset:0;z-index:99996;
    background:rgba(0,0,0,0.55);
    display:flex;align-items:flex-end;justify-content:center;
  `;
  sheet.innerHTML = `
    <div style="
      background:var(--paper);border:4px solid var(--ink);
      border-radius:12px 12px 0 0;
      width:100%;max-width:480px;
      max-height:80vh;display:flex;flex-direction:column;
      box-shadow:0 -6px 0 var(--ink);
    ">
      <!-- Handle -->
      <div style="padding:12px 16px 0;flex-shrink:0;">
        <div style="width:40px;height:4px;background:#ccc;border-radius:2px;margin:0 auto 10px;"></div>
        <div class="font-bangers" style="font-size:1.1rem;letter-spacing:0.06em;color:var(--ink);">
          💬 COMMENTS (${post.commentCount || 0})
        </div>
        <div class="font-bangers" style="font-size:0.85rem;letter-spacing:0.04em;color:var(--ink-mid);margin-bottom:10px;
          white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          ${escHtml(post.title)}
        </div>
      </div>

      <!-- Comments list (scrollable) -->
      <div id="comment-list" style="flex:1;overflow-y:auto;padding:0 14px 10px;">
        <div style="text-align:center;padding:20px;">
          <span class="font-bangers" style="font-size:0.9rem;letter-spacing:0.05em;color:var(--ink-mid);">⏳ LOADING…</span>
        </div>
      </div>

      <!-- Reply input -->
      ${isSignedIn() ? `
        <div style="
          border-top:3px solid var(--ink);padding:10px 14px 16px;
          display:flex;gap:8px;align-items:flex-end;flex-shrink:0;
          background:var(--paper);
        ">
          <textarea id="comment-input" rows="2" maxlength="500"
            placeholder="Write a comment…"
            style="
              flex:1;padding:8px 10px;
              border:3px solid var(--ink);border-radius:6px;
              font-family:'Comic Neue',cursive;font-weight:700;font-size:0.85rem;
              box-shadow:2px 2px 0 var(--ink);box-sizing:border-box;
              outline:none;resize:none;
            "></textarea>
          <button id="comment-send" style="
            padding:8px 12px;
            background:var(--red);color:#fff;
            border:3px solid var(--ink);border-radius:6px;
            font-family:'Bangers',cursive;font-size:0.9rem;letter-spacing:0.06em;
            box-shadow:2px 2px 0 var(--ink);cursor:pointer;flex-shrink:0;
          ">SEND 🕸️</button>
        </div>
      ` : `
        <div style="border-top:3px solid var(--ink);padding:12px 14px;text-align:center;flex-shrink:0;background:var(--paper);">
          <div class="font-comic" style="font-size:0.78rem;font-weight:700;color:var(--ink-mid);">
            🔒 Sign in with your college email to reply
          </div>
        </div>
      `}
    </div>
  `;

  document.body.appendChild(sheet);
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.remove(); });

  // Load comments
  const commentList = sheet.querySelector('#comment-list');
  const comments = await fetchComments(post.id);
  if (comments.length === 0) {
    commentList.innerHTML = `
      <div style="text-align:center;padding:24px;">
        <div class="font-bangers" style="font-size:0.95rem;letter-spacing:0.05em;color:var(--ink-mid);">
          🕸️ NO COMMENTS YET — BE FIRST!
        </div>
      </div>`;
  } else {
    commentList.innerHTML = comments.map(c => renderCommentRow(c, uid, post.id)).join('');
    wireCommentDeletes(commentList, post.id, sheet);
    commentList.scrollTop = commentList.scrollHeight;
  }

  // Send button
  const sendBtn     = sheet.querySelector('#comment-send');
  const commentInput = sheet.querySelector('#comment-input');
  if (sendBtn && commentInput) {
    sendBtn.addEventListener('click', async () => {
      const body = commentInput.value.trim();
      if (!body) return;
      sendBtn.disabled    = true;
      sendBtn.textContent = '⏳';
      try {
        const cid = await addComment(post.id, {
          uid,
          heroAlias: profile?.heroAlias || user.displayName || 'Anonymous Hero',
          body,
        });
        // Update local count
        post.commentCount = (post.commentCount || 0) + 1;
        // Update button in feed
        const feedBtn = container?.querySelector(`.comm-comment-btn[data-post-id="${post.id}"]`);
        if (feedBtn) feedBtn.textContent = `💬 ${post.commentCount}`;
        // Append new comment
        const newComment = {
          id: cid, uid, heroAlias: profile?.heroAlias || user.displayName || 'Hero',
          body, createdAt: { toDate: () => new Date() },
        };
        commentList.insertAdjacentHTML('beforeend', renderCommentRow(newComment, uid, post.id));
        wireCommentDeletes(commentList, post.id, sheet);
        commentList.scrollTop = commentList.scrollHeight;
        commentInput.value = '';
      } catch(e) {
        renderToast('Error!', 'Comment failed — check connection.', '❌', 3000);
      }
      sendBtn.disabled    = false;
      sendBtn.textContent = 'SEND 🕸️';
    });
  }
}

function renderCommentRow(c, currentUid, postId) {
  const isOwn = currentUid && c.uid === currentUid;
  return `
    <div class="comm-comment-row" style="
      border-bottom:2px solid var(--paper-dark);
      padding:10px 0;display:flex;gap:8px;align-items:flex-start;
    ">
      <div style="flex:1;">
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">
          <span class="font-bangers" style="font-size:0.75rem;letter-spacing:0.04em;color:var(--ink);">
            🦸 ${escHtml(c.heroAlias || 'Hero')}
          </span>
          <span class="font-comic" style="font-size:0.62rem;color:var(--ink-mid);font-weight:700;">
            ${relativeTime(c.createdAt)}
          </span>
        </div>
        <div class="font-comic" style="font-size:0.82rem;font-weight:700;color:var(--ink-mid);line-height:1.5;">
          ${escHtml(c.body)}
        </div>
      </div>
      ${isOwn ? `
        <button class="comm-delete-comment" data-comment-id="${c.id}" data-post-id="${postId}"
                style="background:none;border:none;cursor:pointer;opacity:0.45;font-size:0.85rem;flex-shrink:0;padding:4px;">
          🗑️
        </button>
      ` : ''}
    </div>
  `;
}

function wireCommentDeletes(container, postId, sheet) {
  container.querySelectorAll('.comm-delete-comment').forEach(btn => {
    // Re-attach only once
    const newBtn = btn.cloneNode(true);
    btn.replaceWith(newBtn);
    newBtn.addEventListener('click', async () => {
      if (!confirm('Delete comment?')) return;
      try {
        await deleteComment(postId, newBtn.dataset.commentId);
        const row = newBtn.closest('.comm-comment-row');
        if (row) row.remove();
        renderToast('Deleted!', 'Comment removed.', '✅', 2000);
      } catch(e) { renderToast('Error!', 'Could not delete.', '❌', 3000); }
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// SIGN-IN NUDGE
// ─────────────────────────────────────────────────────────────────────────────

function showSignInNudge() {
  renderToast(
    '🔒 Sign In Required',
    'Sign in with your @bmu.edu.in email to post and upvote!',
    '🕷️',
    5000
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// UTILS
// ─────────────────────────────────────────────────────────────────────────────

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

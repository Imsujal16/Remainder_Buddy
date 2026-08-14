/**
 * auth-ui.js — Spider-Sense Phase 2
 *
 * Renders:
 *  - Sign-in panel / user profile card in the dashboard
 *  - Hero Alias picker modal (shown after first sign-in)
 *  - Account menu (shown when tapping the avatar)
 */

import {
  signInWithBMU, signOut, onAuthChange,
  saveHeroAlias, isSignedIn, getCurrentProfile,
} from './auth.js';
import { renderToast } from './notifications.js';
import { renderSprite } from './sprite.js';

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC: render the auth card (call from dashboard tab or settings)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Inject the auth card into `container` and keep it in sync with auth state.
 * Returns an unsubscribe function.
 */
export function mountAuthCard(container) {
  const unsubscribe = onAuthChange(({ user, profile }) => {
    container.innerHTML = user
      ? renderSignedInCard(user, profile)
      : renderSignedOutCard();
    wireAuthCard(container, user, profile);
  });
  return unsubscribe;
}

// ─────────────────────────────────────────────────────────────────────────────
// INTERNAL: HTML renderers
// ─────────────────────────────────────────────────────────────────────────────

function renderSignedOutCard() {
  return `
    <div class="panel panel-paper" style="padding:22px 18px 20px;text-align:center;position:relative;overflow:hidden;">
      <div style="position:absolute;inset:0;opacity:0.04;" class="action-lines-dark action-lines"></div>

      <!-- Breathing Spider Mascot -->
      <div class="auth-mascot-zone sprite-wrap" style="height:120px;width:105px;margin:0 auto 4px;position:relative;z-index:2;display:flex;align-items:center;justify-content:center;"></div>

      <div class="font-bangers" style="font-size:1.55rem;letter-spacing:0.06em;color:var(--ink);line-height:1.1;position:relative;z-index:2;">
        JOIN THE WEB!
      </div>
      <div class="font-comic" style="font-size:0.82rem;color:var(--ink-mid);font-weight:700;margin:8px auto 18px;max-width:290px;line-height:1.5;position:relative;z-index:2;">
        Sign in with your <strong>@bmu.edu.in</strong> college email to unlock
        Community Feed, Cloud Backup, and more. 🎓
      </div>

      <!-- Sign-in button -->
      <button id="auth-signin-btn"
        style="
          display:flex;align-items:center;justify-content:center;gap:10px;
          width:100%;padding:13px 18px;
          background:var(--white);
          color:var(--ink);
          border:3px solid var(--ink);
          border-radius:6px;
          font-family:'Bangers',cursive;
          font-size:1.1rem;
          letter-spacing:0.08em;
          cursor:pointer;
          box-shadow:4px 4px 0 var(--ink);
          transition:transform 0.1s,box-shadow 0.1s;
          position:relative;z-index:2;
        "
        onmouseover="this.style.transform='translate(-2px,-2px)';this.style.boxShadow='6px 6px 0 var(--ink)';"
        onmouseout="this.style.transform='';this.style.boxShadow='4px 4px 0 var(--ink)';"
      >
        <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg"
             width="20" height="20" alt="Google" style="flex-shrink:0;">
        SIGN IN WITH GOOGLE
      </button>

      <div class="font-comic" style="font-size:0.7rem;color:var(--ink-mid);font-weight:700;margin-top:12px;opacity:0.75;position:relative;z-index:2;">
        🔒 Only @bmu.edu.in accounts accepted · Timetable reminders work without login
      </div>
    </div>
  `;
}

function renderSignedInCard(user, profile) {
  const alias   = profile?.heroAlias  || '';
  const batch   = profile?.batch      || '';
  const branch  = profile?.branch     || '';
  const initial = (user.displayName || user.email || '?')[0].toUpperCase();
  const photo   = user.photoURL;

  return `
    <div class="panel panel-paper" style="padding:16px;position:relative;overflow:hidden;">
      <div style="position:absolute;inset:0;opacity:0.04;" class="action-lines-dark action-lines"></div>

      <!-- Profile row -->
      <div style="display:flex;align-items:center;gap:12px;position:relative;z-index:1;">

        <!-- Avatar -->
        <div id="auth-avatar-btn" style="
          width:52px;height:52px;border-radius:50%;
          border:3px solid var(--ink);
          overflow:hidden;flex-shrink:0;cursor:pointer;
          box-shadow:3px 3px 0 var(--ink);
          background:var(--red);
          display:flex;align-items:center;justify-content:center;
          font-family:'Bangers',cursive;font-size:1.5rem;color:#fff;
          position:relative;
        ">
          ${photo
            ? `<img src="${photo}" width="52" height="52" style="width:100%;height:100%;object-fit:cover;" referrerpolicy="no-referrer">`
            : initial}
        </div>

        <!-- Name + meta -->
        <div style="flex:1;min-width:0;">
          <div class="font-bangers" style="font-size:1rem;letter-spacing:0.05em;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
            ${alias ? `🦸 ${alias}` : (user.displayName || 'HERO')}
          </div>
          <div class="font-comic" style="font-size:0.72rem;color:var(--ink-mid);font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
            ${user.email}
          </div>
          ${batch ? `
            <div style="display:flex;gap:5px;margin-top:4px;">
              <span class="caption-box blue" style="font-size:0.56rem;letter-spacing:0.1em;">BATCH ${batch}</span>
              <span class="caption-box"      style="font-size:0.56rem;letter-spacing:0.1em;">${branch}</span>
            </div>
          ` : ''}
        </div>

        <!-- Edit / menu button -->
        <button id="auth-menu-btn" style="
          background:var(--yellow);border:2px solid var(--ink);
          border-radius:4px;box-shadow:2px 2px 0 var(--ink);
          padding:6px 10px;cursor:pointer;flex-shrink:0;
          font-family:'Bangers',cursive;font-size:0.75rem;letter-spacing:0.06em;
        ">✏️ EDIT</button>
      </div>

      <!-- Alias prompt (if no alias set yet) -->
      ${!alias ? `
        <div style="
          margin-top:14px;padding:10px 12px;
          background:var(--yellow);border:2px dashed var(--ink);border-radius:6px;
          display:flex;align-items:center;gap:8px;
          position:relative;z-index:1;cursor:pointer;
        " id="auth-set-alias-banner">
          <span style="font-size:1.2rem;">🦸</span>
          <div>
            <div class="font-bangers" style="font-size:0.9rem;letter-spacing:0.05em;">PICK YOUR HERO ALIAS!</div>
            <div class="font-comic" style="font-size:0.7rem;font-weight:700;color:var(--ink-mid);">
              Your anonymous name shown in the Community. Tap to set!
            </div>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

// ─────────────────────────────────────────────────────────────────────────────
// INTERNAL: Wire events onto the rendered card
// ─────────────────────────────────────────────────────────────────────────────

function wireAuthCard(container, user, profile) {
  // Render breathing upside-down Spider mascot in signed-out card
  const mascotZone = container.querySelector('.auth-mascot-zone');
  if (mascotZone && mascotZone.children.length === 0) {
    renderSprite(mascotZone, 'upside_down', { anim: 'animate-float' });
  }

  // Sign-in button
  const signinBtn = container.querySelector('#auth-signin-btn');
  if (signinBtn) {
    signinBtn.addEventListener('click', async () => {
      signinBtn.disabled    = true;
      signinBtn.textContent = '⏳ SIGNING IN…';
      const result = await signInWithBMU();
      if (result.error) {
        renderToast('Access Denied 🕸️', result.error, '❌', 5000);
        signinBtn.disabled    = false;
        signinBtn.innerHTML   = `<img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" width="20" height="20" alt="Google" style="flex-shrink:0;"> SIGN IN WITH GOOGLE`;
      } else if (result.user) {
        // First-time: show alias picker
        if (!result.profile?.heroAlias) {
          showAliasModal(result.user, result.profile);
        } else {
          renderToast('Welcome back! 🕷️', `Hey ${result.profile.heroAlias}! Web-slingin\' ready.`, '✅', 4000);
        }
      }
    });
  }

  // Edit / menu button
  const menuBtn = container.querySelector('#auth-menu-btn');
  if (menuBtn) {
    menuBtn.addEventListener('click', () => showAccountMenu(user, profile));
  }

  // Alias banner
  const aliasBanner = container.querySelector('#auth-set-alias-banner');
  if (aliasBanner) {
    aliasBanner.addEventListener('click', () => showAliasModal(user, profile));
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Hero Alias Modal
// ─────────────────────────────────────────────────────────────────────────────

export function showAliasModal(user, profile) {
  if (document.getElementById('auth-alias-modal')) return;

  const current = profile?.heroAlias || '';
  const modal   = document.createElement('div');
  modal.id      = 'auth-alias-modal';
  modal.style.cssText = `
    position:fixed;inset:0;z-index:99998;
    background:rgba(0,0,0,0.65);
    display:flex;align-items:center;justify-content:center;
    padding:20px;
    font-family:'Bangers',cursive;
  `;
  modal.innerHTML = `
    <div style="
      background:#fff;border:4px solid #111;border-radius:8px;
      box-shadow:6px 6px 0 #111;max-width:360px;width:100%;
      padding:28px 24px 20px;text-align:center;
    ">
      <div style="font-size:3rem;margin-bottom:6px;">🦸</div>
      <div style="font-size:1.6rem;letter-spacing:0.08em;color:#111;line-height:1.1;">
        ${current ? 'CHANGE YOUR' : 'PICK YOUR'}<br>HERO ALIAS!
      </div>
      <div style="font-family:'Comic Neue',cursive;font-size:0.82rem;margin:12px 0 16px;color:#555;font-weight:700;line-height:1.5;">
        This is your <strong>anonymous</strong> public name in the Community. Your real name stays hidden. 🕵️
      </div>

      <input id="alias-input"
        type="text"
        maxlength="30"
        placeholder="e.g. Ghost Spider, Web Slinger…"
        value="${current}"
        style="
          width:100%;padding:10px 14px;
          border:3px solid #111;border-radius:6px;
          font-family:'Comic Neue',cursive;font-weight:700;font-size:1rem;
          box-shadow:3px 3px 0 #111;box-sizing:border-box;
          outline:none;margin-bottom:6px;text-align:center;
        "
      >
      <div id="alias-err" style="font-family:'Comic Neue',cursive;font-size:0.78rem;color:#E8392A;font-weight:700;min-height:18px;margin-bottom:10px;"></div>

      <button id="alias-save-btn" style="
        width:100%;padding:13px;background:#1565C0;color:#fff;
        border:3px solid #111;border-radius:6px;
        font-family:'Bangers',cursive;font-size:1.3rem;letter-spacing:0.1em;
        cursor:pointer;box-shadow:4px 4px 0 #111;
        transition:transform 0.1s,box-shadow 0.1s;margin-bottom:8px;
      ">🕸️ LOCK IN ALIAS</button>

      <button id="alias-cancel-btn" style="
        background:none;border:none;font-family:'Comic Neue',cursive;
        font-size:0.78rem;color:#999;cursor:pointer;font-weight:700;
      ">Cancel</button>
    </div>
  `;

  document.body.appendChild(modal);

  const input   = modal.querySelector('#alias-input');
  const errEl   = modal.querySelector('#alias-err');
  const saveBtn = modal.querySelector('#alias-save-btn');
  const cancelBtn = modal.querySelector('#alias-cancel-btn');

  input.focus();
  input.select();

  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveBtn.click(); });
  cancelBtn.addEventListener('click', () => modal.remove());

  saveBtn.addEventListener('click', async () => {
    const alias = input.value.trim();
    if (!alias) {
      errEl.textContent     = '⚠️ Enter a hero alias to continue!';
      input.style.borderColor = '#E8392A';
      input.focus();
      return;
    }
    if (alias.length < 2) {
      errEl.textContent     = '⚠️ Alias must be at least 2 characters!';
      input.style.borderColor = '#E8392A';
      return;
    }

    saveBtn.disabled    = true;
    saveBtn.textContent = '⏳ SAVING…';

    try {
      await saveHeroAlias(alias);
      modal.remove();
      renderToast('Hero Alias Set! 🦸', `You are now "${alias}" on the Web!`, '✅', 4000);
    } catch (e) {
      errEl.textContent   = '⚠️ Save failed — check your connection.';
      saveBtn.disabled    = false;
      saveBtn.textContent = '🕸️ LOCK IN ALIAS';
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Account Menu (bottom sheet)
// ─────────────────────────────────────────────────────────────────────────────

function showAccountMenu(user, profile) {
  if (document.getElementById('auth-account-menu')) return;

  const alias  = profile?.heroAlias  || user?.displayName || 'Hero';
  const batch  = profile?.batch      || '';
  const branch = profile?.branch     || '';

  const sheet = document.createElement('div');
  sheet.id    = 'auth-account-menu';
  sheet.style.cssText = `
    position:fixed;inset:0;z-index:99997;
    background:rgba(0,0,0,0.5);
    display:flex;align-items:flex-end;justify-content:center;
  `;
  sheet.innerHTML = `
    <div style="
      background:#fff;border:4px solid #111;
      border-radius:12px 12px 0 0;
      width:100%;max-width:480px;
      padding:24px 20px 32px;
      box-shadow:0 -6px 0 #111;
      font-family:'Bangers',cursive;
    ">
      <!-- Handle bar -->
      <div style="width:40px;height:4px;background:#ccc;border-radius:2px;margin:0 auto 18px;"></div>

      <!-- User info -->
      <div style="text-align:center;margin-bottom:18px;">
        <div style="font-size:1.5rem;letter-spacing:0.06em;color:#111;">🦸 ${alias}</div>
        <div style="font-family:'Comic Neue',cursive;font-size:0.8rem;color:#666;font-weight:700;margin-top:4px;">
          ${user?.email || ''}
        </div>
        ${batch ? `
          <div style="display:flex;gap:6px;justify-content:center;margin-top:6px;">
            <span class="caption-box blue" style="font-size:0.6rem;">BATCH ${batch}</span>
            <span class="caption-box"      style="font-size:0.6rem;">${branch}</span>
          </div>
        ` : ''}
      </div>

      <!-- Actions -->
      <div style="display:flex;flex-direction:column;gap:10px;">
        <button id="menu-change-alias" style="
          width:100%;padding:12px;background:var(--yellow);color:#111;
          border:3px solid #111;border-radius:6px;
          font-family:'Bangers',cursive;font-size:1.05rem;letter-spacing:0.08em;
          cursor:pointer;box-shadow:3px 3px 0 #111;
        ">✏️ CHANGE HERO ALIAS</button>

        <button id="menu-signout" style="
          width:100%;padding:12px;background:#fff;color:#E8392A;
          border:3px solid #E8392A;border-radius:6px;
          font-family:'Bangers',cursive;font-size:1.05rem;letter-spacing:0.08em;
          cursor:pointer;box-shadow:3px 3px 0 #E8392A;
        ">🚪 SIGN OUT</button>
      </div>
    </div>
  `;

  document.body.appendChild(sheet);

  // Close on backdrop click
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) sheet.remove();
  });

  sheet.querySelector('#menu-change-alias').addEventListener('click', () => {
    sheet.remove();
    showAliasModal(user, profile);
  });

  sheet.querySelector('#menu-signout').addEventListener('click', async () => {
    sheet.remove();
    await signOut();
    renderToast('Signed out! 🕸️', 'See you next mission, hero!', '👋', 3500);
  });
}

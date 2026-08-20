/**
 * classroom-ui.js — Phase 4: Tasks Tab UI
 *
 * Renders the 📋 TASKS tab with:
 *  - Google Classroom connect/sync controls
 *  - Assignment cards (grouped: TODO / DONE)
 *  - Gemini AI step breakdown per card
 *  - Mark-done toggle
 */

import {
  connectClassroom, isClassroomConnected, disconnectClassroom,
  syncClassroom, getCachedAssignments, getAssignmentsFromFirestore,
  markAssignmentDone, saveAISteps, toggleAIStep,
  generateAISteps, turnInAssignment,
  silentRefreshClassroomToken, hasEverConnected,
  formatDueLabel, getDueColor, getDueDiff,
} from './classroom.js';
import { getCurrentUser, isSignedIn } from './auth.js';
import { renderToast } from './notifications.js';

// ─────────────────────────────────────────────────────────────────────────────
// MOUNT
// ─────────────────────────────────────────────────────────────────────────────

let _assignments    = [];
const _collapsedSteps = new Set(); // tracks which assignment IDs have steps collapsed

export function mountClassroomFeed(container) {
  _assignments = [];
  container.innerHTML = renderShell();
  _loadAndRender(container);
}

// ─────────────────────────────────────────────────────────────────────────────
// LOAD & RENDER
// ─────────────────────────────────────────────────────────────────────────────

async function _loadAndRender(container) {
  const user = getCurrentUser();

  if (!isSignedIn()) {
    container.innerHTML = renderSignedOutState();
    return;
  }

  // 1. Show cached assignments immediately (0ms delay)
  const cache = getCachedAssignments();
  if (cache?.assignments?.length > 0) {
    _assignments = cache.assignments;
    _renderFeed(container, cache.syncedAt);
  } else {
    _setBodyLoading(container, '⏳ LOADING ASSIGNMENTS…');
  }

  // 2. Load latest assignments from Firestore (cross-device persistence + AI steps)
  let foundInFirestore = false;
  try {
    const firestoreData = await getAssignmentsFromFirestore(user.uid);
    if (firestoreData && firestoreData.length > 0) {
      _assignments = firestoreData;
      foundInFirestore = true;
      _renderFeed(container, cache?.syncedAt || null);
    }
  } catch (e) {
    console.warn('[CLASSROOM-UI] Firestore load error:', e);
  }

  // 3. Only show connect card if user has zero data and has never connected
  if (_assignments.length === 0 && !foundInFirestore) {
    if (!hasEverConnected()) {
      container.innerHTML = renderDisconnectedState();
      _wireConnectBtn(container);
    } else {
      _renderFeed(container, null);
    }
  }
}

function _renderFeed(container, syncedAt) {
  const todo     = _assignments.filter(a => a.state === 'TODO');
  const done     = _assignments.filter(a => a.state !== 'TODO');
  const lastSync = syncedAt
    ? _relTime(syncedAt)
    : 'tap Sync to refresh';

  const body = container.querySelector('#classroom-body');
  if (!body) return;

  body.innerHTML = `
    <!-- Sync bar panel -->
    <div class="panel panel-paper" style="padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;">
      <div>
        <div class="font-bangers" style="font-size:0.65rem;letter-spacing:0.1em;color:var(--ink-mid);">LAST SYNCED</div>
        <div class="font-comic" style="font-size:0.82rem;color:var(--ink);font-weight:700;">
          ${lastSync}
        </div>
      </div>
      <button id="classroom-sync-btn" class="btn-comic blue" style="font-size:0.82rem;padding:7px 14px;margin:0;">
        🔄 SYNC NOW
      </button>
    </div>

    <!-- TODO section -->
    ${todo.length > 0 ? `
      <div class="caption-box" style="font-size:0.7rem;background:var(--yellow);color:var(--ink);letter-spacing:0.08em;align-self:flex-start;margin-top:4px;margin-bottom:2px;">
        📌 PENDING MISSIONS (${todo.length})
      </div>
      <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:8px;">
        ${todo.map(a => renderAssignmentCard(a)).join('')}
      </div>
    ` : `
      <div class="panel panel-paper" style="padding:24px;text-align:center;">
        <div style="font-size:2.6rem;margin-bottom:6px;">🎉</div>
        <div class="font-bangers" style="font-size:1.25rem;letter-spacing:0.06em;color:var(--ink);">ALL MISSIONS CLEAR!</div>
        <div class="font-comic" style="font-size:0.8rem;color:var(--ink-mid);font-weight:700;margin-top:4px;">No pending assignments, hero! 🕸️</div>
      </div>
    `}

    <!-- DONE section -->
    ${done.length > 0 ? `
      <div class="caption-box" style="font-size:0.7rem;background:#22c55e;color:#fff;border-color:var(--ink);letter-spacing:0.08em;align-self:flex-start;margin-top:8px;margin-bottom:2px;">
        ✅ COMPLETED (${done.length})
      </div>
      <div style="display:flex;flex-direction:column;gap:10px;">
        ${done.map(a => renderAssignmentCard(a, true)).join('')}
      </div>
    ` : ''}

    <!-- Disconnect link -->
    <div style="text-align:center;padding:12px 0 4px;">
      <button id="classroom-disconnect-btn" style="background:none;border:none;font-family:'Comic Neue',cursive;font-size:0.75rem;color:var(--paper-dark);font-weight:700;cursor:pointer;text-decoration:underline;opacity:0.85;">
        Disconnect Google Classroom
      </button>
    </div>
  `;

  _wireFeedEvents(container);
}

// ─────────────────────────────────────────────────────────────────────────────
// CARD RENDERER
// ─────────────────────────────────────────────────────────────────────────────

function renderAssignmentCard(a, isCompact = false) {
  const isDone         = a.state !== 'TODO';
  const diff           = getDueDiff(a.dueDate);
  const isOverdue      = diff !== null && diff < 0;
  // Don't scream OVERDUE on completed/done assignments — show neutral due date instead
  const dueLabel       = isDone && isOverdue
    ? (a.dueDate ? formatDueDateNeutral(a.dueDate) : 'NO DEADLINE')
    : formatDueLabel(a.dueDate);
  const dueColor       = isDone ? 'var(--ink-mid)' : getDueColor(a.dueDate);
  const hasSteps       = a.aiSteps && a.aiSteps.length > 0;
  const isCollapsed    = _collapsedSteps.has(a.id);
  const completedSteps = hasSteps ? a.aiSteps.filter(s => s.done).length : 0;

  return `
    <div class="assignment-card panel panel-paper" data-assignment-id="${a.id}"
         style="padding:14px;position:relative;overflow:hidden;${isDone ? 'opacity:0.72;' : ''}">
      <div style="position:absolute;inset:0;opacity:0.03;" class="action-lines"></div>

      <!-- Top row: course + deadline -->
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;position:relative;z-index:1;">
        <span class="caption-box blue" style="font-size:0.55rem;letter-spacing:0.08em;max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
          ${_escHtml(a.courseName)}
        </span>
        <span class="font-bangers" style="font-size:0.75rem;letter-spacing:0.04em;color:${dueColor};">
          ${dueLabel}
        </span>
      </div>

      <!-- Title -->
      <div class="font-bangers" style="font-size:1.05rem;letter-spacing:0.03em;color:var(--ink);line-height:1.2;margin-bottom:${isCompact ? '8px' : '10px'};position:relative;z-index:1;">
        ${_escHtml(a.title)}
      </div>

      ${!isCompact && hasSteps && !isCollapsed ? `
        <!-- AI Steps: expanded view -->
        <div style="margin-bottom:10px;position:relative;z-index:1;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
            <span class="font-bangers" style="font-size:0.65rem;letter-spacing:0.06em;color:var(--ink-mid);">⚡ SPIDER-PLAN</span>
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="font-comic" style="font-size:0.62rem;font-weight:700;color:var(--ink-mid);">${completedSteps}/${a.aiSteps.length} done</span>
              <button class="classroom-steps-toggle" data-assignment-id="${a.id}"
                      style="background:none;border:1.5px solid var(--ink-mid);border-radius:4px;padding:1px 7px;font-family:'Bangers',cursive;font-size:0.62rem;letter-spacing:0.06em;color:var(--ink-mid);cursor:pointer;line-height:1.6;">
                ✕ CLOSE
              </button>
            </div>
          </div>
          <div style="height:5px;background:var(--paper-dark);border:1.5px solid var(--ink);border-radius:3px;overflow:hidden;">
            <div style="height:100%;width:${Math.round(completedSteps / a.aiSteps.length * 100)}%;background:var(--blue-mid);transition:width 0.3s;"></div>
          </div>
        </div>

        ${a.aiSummary ? `
          <!-- What's being asked -->
          <div style="margin-bottom:7px;padding:8px 10px;background:rgba(59,130,246,0.07);border:1.5px solid var(--blue-mid);border-radius:6px;position:relative;z-index:1;">
            <div class="font-bangers" style="font-size:0.58rem;letter-spacing:0.1em;color:var(--blue-mid);margin-bottom:2px;">📋 WHAT'S BEING ASKED</div>
            <div class="font-comic" style="font-size:0.75rem;font-weight:700;color:var(--ink);line-height:1.5;">${_escHtml(a.aiSummary)}</div>
          </div>
        ` : ''}

        ${a.aiSolutionBrief ? `
          <!-- Solution approach -->
          <div style="margin-bottom:9px;padding:8px 10px;background:rgba(34,197,94,0.07);border:1.5px solid #22c55e;border-radius:6px;position:relative;z-index:1;">
            <div class="font-bangers" style="font-size:0.58rem;letter-spacing:0.1em;color:#16a34a;margin-bottom:2px;">🧠 HOW TO APPROACH</div>
            <div class="font-comic" style="font-size:0.75rem;font-weight:700;color:var(--ink);line-height:1.5;">${_escHtml(a.aiSolutionBrief)}</div>
          </div>
        ` : ''}
        <div style="display:flex;flex-direction:column;gap:5px;margin-bottom:10px;position:relative;z-index:1;">
          ${a.aiSteps.map((step, idx) => `
            <label class="ai-step-row" data-assignment-id="${a.id}" data-step-idx="${idx}"
                   style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;padding:5px 8px;border:1.5px solid ${step.done ? 'var(--blue-mid)' : 'var(--paper-dark)'};border-radius:5px;background:${step.done ? 'rgba(59,130,246,0.08)' : 'transparent'};transition:all 0.15s;">
              <input type="checkbox" ${step.done ? 'checked' : ''} style="margin-top:2px;flex-shrink:0;accent-color:var(--blue-mid);" readonly>
              <span class="font-comic" style="font-size:0.78rem;font-weight:700;line-height:1.4;color:${step.done ? 'var(--ink-mid)' : 'var(--ink)'};text-decoration:${step.done ? 'line-through' : 'none'};">
                ${step.emoji || ''} ${_escHtml(step.text)}
              </span>
            </label>
          `).join('')}
        </div>
      ` : !isCompact && hasSteps && isCollapsed ? `
        <!-- AI Steps: collapsed pill -->
        <div style="margin-bottom:10px;position:relative;z-index:1;">
          <button class="classroom-steps-toggle" data-assignment-id="${a.id}"
                  style="display:flex;align-items:center;gap:6px;background:none;border:1.5px solid var(--paper-dark);border-radius:5px;padding:5px 10px;font-family:'Bangers',cursive;font-size:0.7rem;letter-spacing:0.06em;color:var(--ink-mid);cursor:pointer;width:100%;">
            ⚡ SPIDER-PLAN &nbsp;<span style="font-size:0.6rem;">▼ SHOW STEPS (${completedSteps}/${a.aiSteps.length} done)</span>
          </button>
        </div>
      ` : ''}

      <!-- Action row -->
      <div style="display:flex;align-items:center;gap:7px;position:relative;z-index:1;flex-wrap:wrap;">
        ${!isDone ? `
          ${!hasSteps ? `
            <button class="btn-comic classroom-ai-btn" data-assignment-id="${a.id}"
                    style="font-size:0.72rem;padding:5px 10px;background:var(--yellow);color:var(--ink);border-color:var(--ink);">
              ⚡ ANALYZE
            </button>
          ` : (() => {
            const reCount = a.aiReanalyzeCount || 0;
            const remaining = 1 - reCount;
            return remaining > 0 ? `
              <button class="btn-comic classroom-reanalyze-btn" data-assignment-id="${a.id}"
                      style="font-size:0.68rem;padding:4px 9px;background:var(--paper-dark);color:var(--ink-mid);border-color:var(--ink-mid);"
                      title="${remaining} re-analyze left">
                🔄 RE-ANALYZE (${remaining} left)
              </button>
            ` : `
              <span class="font-comic" style="font-size:0.62rem;color:var(--ink-mid);font-weight:700;opacity:0.7;">🔄 Limit reached</span>
            `;
          })()}
          <button class="btn-comic classroom-done-btn" data-assignment-id="${a.id}"
                  style="font-size:0.72rem;padding:5px 10px;background:var(--white);color:var(--ink);">
            ✅ MARK DONE
          </button>
        ` : `
          <span class="caption-box" style="font-size:0.58rem;background:#22c55e;color:#fff;border-color:#22c55e;">COMPLETED ✓</span>
        `}
        ${a.link ? `
          <a href="${a.link}" target="_blank" rel="noopener noreferrer"
             class="btn-comic" style="font-size:0.72rem;padding:5px 10px;text-decoration:none;">
            🔗 OPEN
          </a>
        ` : ''}
        ${isOverdue && !isDone ? `
          <span class="caption-box red" style="font-size:0.55rem;letter-spacing:0.08em;">OVERDUE ⚠️</span>
        ` : ''}
      </div>
    </div>
  `;
}


// ─────────────────────────────────────────────────────────────────────────────
// STATIC SCREENS
// ─────────────────────────────────────────────────────────────────────────────

function renderShell() {
  return `
    <div id="classroom-feed" style="display:flex;flex-direction:column;gap:10px;">

      <!-- Header panel -->
      <div class="panel" style="background:linear-gradient(135deg,#B52A1D 0%,#E8392A 55%,#D4C100 100%);padding:16px;position:relative;overflow:hidden;">
        <div style="position:absolute;top:-10px;right:-10px;font-size:5rem;opacity:0.12;transform:rotate(12deg);pointer-events:none;">📋</div>
        <div style="position:absolute;top:12px;right:14px;">
          <div class="caption-box" style="background:var(--yellow);color:var(--ink);font-size:0.6rem;letter-spacing:0.12em;">AI POWERED</div>
        </div>
        <div class="font-bangers text-white" style="font-size:1.85rem;letter-spacing:0.06em;line-height:1;text-shadow:2px 2px 0 var(--ink);">
          📋 TASK-SLINGER
        </div>
        <div class="font-bangers" style="color:var(--yellow);font-size:0.8rem;letter-spacing:0.18em;margin-top:2px;text-shadow:1px 1px 0 var(--ink);">
          BMU ASSIGNMENT TRACKER
        </div>
        <div class="font-comic text-white" style="font-size:0.75rem;margin-top:8px;font-weight:700;opacity:0.95;text-shadow:1px 1px 0 rgba(0,0,0,0.5);">
          Sync pending Google Classroom assignments & generate AI study roadmaps.
        </div>
      </div>

      <!-- Body -->
      <div id="classroom-body" style="display:flex;flex-direction:column;gap:10px;">
        <div class="panel panel-paper" style="padding:28px;text-align:center;">
          <div class="font-bangers" style="font-size:1.2rem;letter-spacing:0.08em;color:var(--ink-mid);">⏳ LOADING ASSIGNMENTS…</div>
        </div>
      </div>
    </div>
  `;
}

function renderSignedOutState() {
  return `
    <div id="classroom-feed" style="display:flex;flex-direction:column;gap:10px;">
      <div class="panel" style="background:linear-gradient(135deg,#B52A1D 0%,#E8392A 55%,#D4C100 100%);padding:16px;position:relative;overflow:hidden;">
        <div style="position:absolute;top:-10px;right:-10px;font-size:5rem;opacity:0.12;transform:rotate(12deg);pointer-events:none;">📋</div>
        <div class="font-bangers text-white" style="font-size:1.85rem;letter-spacing:0.06em;line-height:1;text-shadow:2px 2px 0 var(--ink);">
          📋 TASK-SLINGER
        </div>
        <div class="font-bangers" style="color:var(--yellow);font-size:0.8rem;letter-spacing:0.18em;margin-top:2px;text-shadow:1px 1px 0 var(--ink);">
          BMU ASSIGNMENT TRACKER
        </div>
      </div>

      <div class="panel panel-paper" style="padding:24px;text-align:center;">
        <div style="font-size:3rem;margin-bottom:8px;">🔒</div>
        <div class="font-bangers" style="font-size:1.3rem;letter-spacing:0.06em;color:var(--ink);">SIGN IN FIRST!</div>
        <div class="font-comic" style="font-size:0.82rem;color:var(--ink-mid);font-weight:700;margin-top:8px;line-height:1.5;max-width:260px;margin-left:auto;margin-right:auto;">
          Sign in with your <strong>@bmu.edu.in</strong> Google account in Settings to use Task-Slinger. 🕸️
        </div>
      </div>
    </div>
  `;
}

function renderDisconnectedState() {
  return `
    <div id="classroom-feed" style="display:flex;flex-direction:column;gap:10px;">
      <div class="panel" style="background:linear-gradient(135deg,#B52A1D 0%,#E8392A 55%,#D4C100 100%);padding:16px;position:relative;overflow:hidden;">
        <div style="position:absolute;top:-10px;right:-10px;font-size:5rem;opacity:0.12;transform:rotate(12deg);pointer-events:none;">📋</div>
        <div class="font-bangers text-white" style="font-size:1.85rem;letter-spacing:0.06em;line-height:1;text-shadow:2px 2px 0 var(--ink);">
          📋 TASK-SLINGER
        </div>
        <div class="font-bangers" style="color:var(--yellow);font-size:0.8rem;letter-spacing:0.18em;margin-top:2px;text-shadow:1px 1px 0 var(--ink);">
          BMU ASSIGNMENT TRACKER
        </div>
      </div>

      <!-- Hero connect card -->
      <div class="panel panel-paper" style="padding:22px 18px;text-align:center;position:relative;overflow:hidden;">
        <div style="position:absolute;inset:0;opacity:0.04;" class="action-lines"></div>
        <div style="font-size:3rem;margin-bottom:8px;animation:breathing-idle 3.6s ease-in-out infinite;display:inline-block;">🧠</div>
        <div class="font-bangers" style="font-size:1.35rem;letter-spacing:0.06em;color:var(--ink);line-height:1.1;">CONNECT GOOGLE<br>CLASSROOM!</div>
        <div class="font-comic" style="font-size:0.82rem;color:var(--ink-mid);font-weight:700;margin:10px auto 18px;max-width:280px;line-height:1.55;">
          1-tap sync pulls all your pending assignments and lets <strong>Gemini AI</strong> break them into actionable steps! 🕸️
        </div>
        <button id="classroom-connect-btn" class="btn-comic red w-full" style="font-size:1rem;padding:12px;letter-spacing:0.06em;">
          🔗 CONNECT GOOGLE CLASSROOM
        </button>
        <div class="font-comic" style="font-size:0.68rem;color:var(--ink-mid);margin-top:10px;opacity:0.8;">
          Only reads your courses & assignments — never posts or edits.
        </div>
      </div>

      <!-- Feature pills -->
      <div style="display:flex;flex-direction:column;gap:7px;">
        ${[
          ['📚','Auto-fetch pending assignments from all active courses'],
          ['🧠','Gemini AI breaks each assignment into step-by-step plan'],
          ['🔔','Push reminder 1 day before every deadline'],
        ].map(([icon, text]) => `
          <div class="panel panel-paper" style="display:flex;align-items:center;gap:10px;padding:10px 12px;">
            <span style="font-size:1.3rem;flex-shrink:0;">${icon}</span>
            <span class="font-comic" style="font-size:0.8rem;font-weight:700;color:var(--ink);">${text}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function _setBodyLoading(container, msg) {
  const body = container.querySelector('#classroom-body');
  if (body) body.innerHTML = `
    <div class="panel panel-paper" style="padding:28px;text-align:center;">
      <div class="font-bangers" style="font-size:1.15rem;letter-spacing:0.08em;color:var(--ink);">${msg}</div>
    </div>
  `;
}

// ─────────────────────────────────────────────────────────────────────────────
// EVENT WIRING
// ─────────────────────────────────────────────────────────────────────────────

function _wireConnectBtn(container) {
  container.querySelector('#classroom-connect-btn')?.addEventListener('click', async () => {
    const btn = container.querySelector('#classroom-connect-btn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ CONNECTING…'; }

    const result = await connectClassroom();
    if (!result.success) {
      if (!result.cancelled) renderToast('Connection Failed', result.error || 'Try again.', '❌', 4000);
      if (btn) { btn.disabled = false; btn.textContent = '🔗 CONNECT GOOGLE CLASSROOM'; }
      return;
    }

    renderToast('Connected! 🎉', 'Syncing your assignments now…', '🧠', 3000);
    container.innerHTML = renderShell();
    await _doSync(container);
  });
}

function _wireFeedEvents(container) {
  const user = getCurrentUser();
  const uid  = user?.uid || null;

  // Sync Now
  container.querySelector('#classroom-sync-btn')?.addEventListener('click', async () => {
    const btn = container.querySelector('#classroom-sync-btn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ SYNCING…'; }
    await _doSync(container);
  });

  // Disconnect
  container.querySelector('#classroom-disconnect-btn')?.addEventListener('click', () => {
    if (!confirm('Disconnect Google Classroom? Your assignment data will be cleared from this device.')) return;
    disconnectClassroom();
    _assignments = [];
    container.innerHTML = renderDisconnectedState();
    _wireConnectBtn(container);
    renderToast('Disconnected', 'Classroom data cleared.', '🔌', 3000);
  });

  // Mark Done
  // Toggle AI Steps collapse/expand
  container.querySelectorAll('.classroom-steps-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.assignmentId;
      if (_collapsedSteps.has(id)) {
        _collapsedSteps.delete(id);
      } else {
        _collapsedSteps.add(id);
      }
      _renderFeed(container, null);
    });
  });

  container.querySelectorAll('.classroom-done-btn').forEach(btn => {

    btn.addEventListener('click', async () => {
      const id = btn.dataset.assignmentId;
      btn.disabled = true;
      await markAssignmentDone(uid, id);
      _assignments = _assignments.map(a => a.id === id ? { ...a, state: 'DONE' } : a);
      renderToast('Done! ✅', 'Assignment marked as completed.', '🎯', 2500);
      _renderFeed(container, null);
    });
  });


  // Analyze with AI
  container.querySelectorAll('.classroom-ai-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.assignmentId;
      const a  = _assignments.find(x => x.id === id);
      if (!a) return;

      btn.disabled    = true;
      btn.textContent = '🧠 ANALYZING…';

      try {
        const result = await generateAISteps(a);
        const { steps, summary = '', solutionBrief = '' } = result;
        if (!steps?.length) throw new Error('No steps returned');

        await saveAISteps(uid, id, steps, summary, solutionBrief);
        _assignments = _assignments.map(x => x.id === id
          ? { ...x, aiSteps: steps, aiSummary: summary, aiSolutionBrief: solutionBrief }
          : x
        );
        renderToast('AI Plan Ready! 🧠', `Spider-Plan generated for "${a.title}"`, '⚡', 4000);
        _renderFeed(container, null);
      } catch (e) {
        console.error('[CLASSROOM-UI] AI error:', e);
        renderToast('AI Failed', 'Check your connection and try again.', '❌', 4000);
        btn.disabled    = false;
        btn.textContent = '⚡ ANALYZE';
      }
    });
  });

  // Re-analyze with AI (max 1 time per assignment)
  container.querySelectorAll('.classroom-reanalyze-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.assignmentId;
      const a  = _assignments.find(x => x.id === id);
      if (!a) return;

      const reCount = a.aiReanalyzeCount || 0;
      if (reCount >= 1) {
        renderToast('Limit Reached 🔄', 'Max 1 re-analysis per assignment.', '⚠️', 3000);
        return;
      }

      btn.disabled    = true;
      btn.textContent = '🧠 RE-ANALYZING…';

      try {
        const result = await generateAISteps(a);
        const { steps, summary = '', solutionBrief = '' } = result;
        if (!steps?.length) throw new Error('No steps returned');

        const newCount = reCount + 1;
        await saveAISteps(uid, id, steps, summary, solutionBrief, newCount);
        _assignments = _assignments.map(x => x.id === id
          ? { ...x, aiSteps: steps, aiSummary: summary, aiSolutionBrief: solutionBrief, aiReanalyzeCount: newCount }
          : x
        );
        renderToast(
          'Re-analyzed! 🔄',
          'Fresh Spider-Plan ready! No re-analyses remaining.',
          '⚡', 4000
        );
        _renderFeed(container, null);
      } catch (e) {
        console.error('[CLASSROOM-UI] Re-analyze error:', e);
        renderToast('AI Failed', 'Check your connection and try again.', '❌', 4000);
        btn.disabled    = false;
        btn.textContent = `🔄 RE-ANALYZE (${1 - (a.aiReanalyzeCount || 0)} left)`;
      }
    });
  });


  // AI Step checkbox toggle
  container.querySelectorAll('.ai-step-row').forEach(row => {
    row.addEventListener('click', async () => {
      const id  = row.dataset.assignmentId;
      const idx = parseInt(row.dataset.stepIdx, 10);
      const newSteps = await toggleAIStep(uid, id, idx, _assignments);
      if (newSteps) {
        _assignments = _assignments.map(x => x.id === id ? { ...x, aiSteps: newSteps } : x);
        _renderFeed(container, null);
      }
    });
  });
}

async function _doSync(container) {
  const user = getCurrentUser();
  const btn  = container.querySelector('#classroom-sync-btn');

  // If token is missing or expired, connect directly within this click gesture
  if (!isClassroomConnected()) {
    if (btn) { btn.disabled = true; btn.textContent = '🔑 RE-CONNECTING…'; }
    const conn = await connectClassroom();
    if (!conn.success) {
      if (!conn.cancelled) {
        renderToast('Sign-In Needed 🔄', conn.error || 'Please connect Google Classroom.', '⚠️', 4000);
      }
      if (btn) { btn.disabled = false; btn.textContent = '🔄 SYNC NOW'; }
      return;
    }
  }

  if (btn) { btn.disabled = true; btn.textContent = '⏳ SYNCING…'; }

  try {
    const synced = await syncClassroom(user?.uid || null);
    _assignments = synced;
    renderToast('Synced! 🎓', `${synced.length} assignment(s) loaded.`, '✅', 3000);
    _renderFeed(container, Date.now());
  } catch (e) {
    console.error('[CLASSROOM-UI] Sync error:', e.message);

    if (e.message === 'CLASSROOM_NOT_CONNECTED' || e.message === 'CLASSROOM_TOKEN_EXPIRED') {
      renderToast('Session Expired 🔄', 'Tap SYNC NOW to refresh.', '⚠️', 4000);
    } else if (e.message === 'CLASSROOM_API_DISABLED') {
      renderToast(
        'API Not Enabled ⚙️',
        'Enable "Google Classroom API" in Google Cloud Console for project slinger-buddy.',
        '❌', 8000
      );
    } else {
      renderToast('Sync Failed ❌', 'Could not reach Google Classroom. Try again.', '❌', 4000);
    }

    if (btn) { btn.disabled = false; btn.textContent = '🔄 SYNC NOW'; }
    if (_assignments.length > 0) {
      _renderFeed(container, null);
    }
  }
}


// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

function _escHtml(str) {
  return String(str || '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function _relTime(ts) {
  const diff = Math.floor((Date.now() - ts) / 1000);
  if (diff < 60)     return 'just now';
  if (diff < 3600)   return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400)  return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

/**
 * Returns a plain "DD MMM" date label without any OVERDUE alarm.
 * Used for completed/done assignments whose due date has already passed.
 */
function formatDueDateNeutral(dueDate) {
  if (!dueDate) return 'NO DEADLINE';
  try {
    const d = new Date(dueDate);
    const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  } catch { return 'NO DEADLINE'; }
}

/**
 * classroom.js — Phase 4: Google Classroom Sync & AI Task-Slinger
 *
 * Flow:
 *  1. connectClassroom()    → Google OAuth popup w/ Classroom scopes → stores access token
 *  2. syncClassroom(uid)    → fetches courses + assignments → saves to Firestore + localStorage
 *  3. generateAISteps(a)    → POST /api/gemini-proxy → returns [{emoji, text}]
 *  4. markAssignmentDone()  → updates Firestore + local cache
 *
 * Token lifespan: 1 hour (sessionStorage). User prompted to reconnect if expired.
 */

import {
  getFirestore,
  doc,
  collection,
  setDoc,
  updateDoc,
  getDocs,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';

// ── Firebase (re-use existing app) ────────────────────────────────────────────
const FIREBASE_CONFIG = {
  apiKey:            'AIzaSyBuaVKFmO_XEZ12q8Ro2kdiQ7FkecQiYcA',
  authDomain:        'slinger-buddy.firebaseapp.com',
  projectId:         'slinger-buddy',
  storageBucket:     'slinger-buddy.firebasestorage.app',
  messagingSenderId: '219750102323',
  appId:             '1:219750102323:web:7e6353ab48422521d7fa46',
};
const _app  = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
const _db   = getFirestore(_app);
const _auth = getAuth(_app);

const CLASSROOM_API  = 'https://classroom.googleapis.com/v1';
const TOKEN_KEY      = 'gclass_token';
const EXPIRY_KEY     = 'gclass_token_expiry';
const CACHE_KEY      = 'gclass_assignments_cache';
const CONNECTED_KEY  = 'gclass_ever_connected'; // persists until explicit disconnect

// ─────────────────────────────────────────────────────────────────────────────
// TOKEN MANAGEMENT
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Trigger Google OAuth popup with Classroom scopes.
 * Stores access token in localStorage (persists across PWA sessions).
 */
export async function connectClassroom() {
  const provider = _buildClassroomProvider('consent');
  try {
    const result     = await signInWithPopup(_auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token      = credential?.accessToken;
    if (!token) throw new Error('No access token returned');

    _storeToken(token);
    localStorage.setItem(CONNECTED_KEY, '1'); // Mark as ever-connected

    return { success: true, token };
  } catch (err) {
    if (
      err.code === 'auth/popup-closed-by-user' ||
      err.code === 'auth/cancelled-popup-request'
    ) return { success: false, cancelled: true };
    console.error('[CLASSROOM] connect error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Attempt a SILENT re-auth without showing any UI.
 * Works as long as the user has an active Google session in the browser.
 * Returns true on success, false if user interaction is needed.
 */
export async function silentRefreshClassroomToken() {
  if (!hasEverConnected()) return false;
  try {
    const provider = _buildClassroomProvider('none'); // prompt:none = no UI
    const result     = await signInWithPopup(_auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token      = credential?.accessToken;
    if (!token) return false;
    _storeToken(token);
    console.log('[CLASSROOM] Token silently refreshed ✅');
    return true;
  } catch (err) {
    console.warn('[CLASSROOM] Silent refresh failed:', err.code);
    return false;
  }
}

/** Returns the current stored token regardless of expiry (caller decides if stale is ok) */
export function getRawClassroomToken() {
  return localStorage.getItem(TOKEN_KEY) || null;
}

/** Returns token only if still within expiry + 10min grace window */
export function getClassroomToken() {
  const token  = localStorage.getItem(TOKEN_KEY);
  const expiry = parseInt(localStorage.getItem(EXPIRY_KEY) || '0', 10);
  if (!token) return null;
  if (Date.now() > expiry + 10 * 60 * 1000) return null; // Hard expired (>110+10 min)
  return token;
}

/** True if user has ever connected Classroom (even if token is stale) */
export function hasEverConnected() {
  return localStorage.getItem(CONNECTED_KEY) === '1';
}

export function isClassroomConnected() {
  return !!getClassroomToken();
}

export function disconnectClassroom() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(EXPIRY_KEY);
  localStorage.removeItem(CONNECTED_KEY); // Full disconnect — user must reconnect manually
  localStorage.removeItem(CACHE_KEY);
}

// ── Internal helpers ─────────────────────────────────────────────────────────
function _buildClassroomProvider(prompt) {
  const p = new GoogleAuthProvider();
  p.addScope('https://www.googleapis.com/auth/classroom.courses.readonly');
  p.addScope('https://www.googleapis.com/auth/classroom.coursework.me.readonly');
  p.addScope('https://www.googleapis.com/auth/classroom.student-submissions.me.readonly');
  p.addScope('https://www.googleapis.com/auth/classroom.coursework.me');
  p.setCustomParameters({ prompt });
  return p;
}

function _storeToken(token) {
  localStorage.setItem(TOKEN_KEY,  token);
  localStorage.setItem(EXPIRY_KEY, String(Date.now() + 110 * 60 * 1000)); // 110 min
}

// ─────────────────────────────────────────────────────────────────────────────
// GOOGLE CLASSROOM API CALLS
// ─────────────────────────────────────────────────────────────────────────────

async function apiGet(path, token, _isRetry = false) {
  const res = await fetch(`${CLASSROOM_API}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(EXPIRY_KEY);

    if (!_isRetry) {
      // Try silent refresh once before giving up
      console.log('[CLASSROOM] 401 received — attempting silent token refresh…');
      const refreshed = await silentRefreshClassroomToken();
      if (refreshed) {
        const newToken = localStorage.getItem(TOKEN_KEY);
        return apiGet(path, newToken, true); // retry once with fresh token
      }
    }

    throw new Error('CLASSROOM_TOKEN_EXPIRED');
  }
  if (res.status === 403) {
    let body = {};
    try { body = await res.json(); } catch { /* ignore */ }
    const msg = body?.error?.message || 'Classroom API access denied';
    console.error('[CLASSROOM] 403 Forbidden:', msg);
    if (msg.includes('disabled') || msg.includes('not been used')) {
      throw new Error('CLASSROOM_API_DISABLED');
    }
    throw new Error(`CLASSROOM_403: ${msg}`);
  }
  if (!res.ok) {
    console.error('[CLASSROOM] API error:', res.status, path);
    throw new Error(`Classroom API ${res.status}: ${path}`);
  }
  return res.json();
}

async function fetchActiveCourses(token) {
  const data = await apiGet('/courses?courseStates=ACTIVE&pageSize=30', token);
  return data.courses || [];
}

async function fetchCoursework(courseId, token) {
  try {
    const data = await apiGet(
      `/courses/${courseId}/courseWork?pageSize=30&orderBy=dueDate desc`,
      token
    );
    return data.courseWork || [];
  } catch { return []; }
}

async function fetchSubmissionState(courseId, cwId, token) {
  try {
    const data = await apiGet(
      `/courses/${courseId}/courseWork/${cwId}/studentSubmissions?userId=me&pageSize=1`,
      token
    );
    const sub = (data.studentSubmissions || [])[0];
    return {
      state:        sub?.state || 'CREATED',
      submissionId: sub?.id   || null,
    };
  } catch { return { state: 'CREATED', submissionId: null }; }
}

function parseDueDate(cw) {
  if (!cw.dueDate) return null;
  const { year, month, day } = cw.dueDate;
  const d = new Date(year, month - 1, day);
  d.setHours(
    cw.dueTime?.hours   || 23,
    cw.dueTime?.minutes || 59,
    0, 0
  );
  return d;
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN SYNC
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fetch all active courses + their assignments, store in Firestore + localStorage.
 * @param {string|null} uid — Firebase Auth UID (null = guest, skip Firestore)
 * @returns {Assignment[]}
 */
export async function syncClassroom(uid) {
  const token = getClassroomToken();
  if (!token) throw new Error('CLASSROOM_NOT_CONNECTED');

  // ── Read existing local state BEFORE syncing ──────────────────────────────
  // This lets us preserve user's DONE marks and AI steps across re-syncs.
  const existingCache = getCachedAssignments();
  const existingById  = {};
  if (existingCache?.assignments) {
    for (const a of existingCache.assignments) {
      existingById[a.id] = {
        state:           a.state,
        aiSteps:         a.aiSteps          || [],
        aiSummary:       a.aiSummary        || '',
        aiSolutionBrief: a.aiSolutionBrief  || '',
        aiReanalyzeCount: a.aiReanalyzeCount || 0,  // ← preserve re-analyze count
      };
    }
  }


  const courses     = await fetchActiveCourses(token);
  const assignments = [];
  const cutoff      = new Date(Date.now() - 3 * 86400000); // Skip >3 days past

  for (const course of courses) {
    const works = await fetchCoursework(course.id, token);
    for (const cw of works) {
      const dueDate = parseDueDate(cw);
      if (dueDate && dueDate < cutoff) continue; // skip old overdue

      const { state: subState, submissionId } = await fetchSubmissionState(course.id, cw.id, token);
      const googleState =
        subState === 'TURNED_IN' || subState === 'RETURNED' ? 'TURNED_IN' : 'TODO';

      // Preserve local DONE state — don't reset what the user already marked done
      const prev       = existingById[cw.id];
      const finalState = prev?.state === 'DONE' ? 'DONE' : googleState;
      const finalSteps = prev?.aiSteps?.length ? prev.aiSteps : [];

      // Extract material titles/links for richer AI context
      const materials = [];
      if (cw.materials) {
        for (const mat of cw.materials.slice(0, 8)) {
          if (mat.driveFile?.driveFile?.title) materials.push(mat.driveFile.driveFile.title);
          else if (mat.link?.url) materials.push(mat.link.url);
          else if (mat.youtubeVideo?.title) materials.push(`YouTube: ${mat.youtubeVideo.title}`);
          else if (mat.form?.title) materials.push(`Form: ${mat.form.title}`);
        }
      }

      assignments.push({
        id:            cw.id,
        courseId:      course.id,
        courseName:    course.name,
        title:         cw.title,
        description:   cw.description || '',
        materials,                           // ← GC attached files/links for AI context
        dueDate:       dueDate ? dueDate.toISOString() : null,
        link:          cw.alternateLink || '',
        submissionId,
        state:         finalState,
        aiSteps:       finalSteps,
        aiSummary:     prev?.aiSummary      || '',
        aiSolutionBrief: prev?.aiSolutionBrief || '',
        aiReanalyzeCount: prev?.aiReanalyzeCount || 0,  // ← preserved across syncs
        aiGeneratedAt: null,
        reminderSent:  false,
        syncedAt:      new Date().toISOString(),
      });
    }
  }

  // ── Save to localStorage cache ────────────────────────────────────────────
  localStorage.setItem(CACHE_KEY, JSON.stringify({
    assignments,
    syncedAt: Date.now(),
  }));

  // ── Save to Firestore (merge so aiSteps / reminderSent are preserved) ─────
  if (uid && assignments.length > 0) {
    await Promise.allSettled(
      assignments.map(a =>
        setDoc(
          doc(_db, 'users', uid, 'assignments', a.id),
          {
            ...a,
            dueDate:  a.dueDate  ? new Date(a.dueDate)  : null,
            syncedAt: serverTimestamp(),
          },
          { merge: true }
        )
      )
    );
  }

  return assignments;
}

// ─────────────────────────────────────────────────────────────────────────────
// LOCAL CACHE
// ─────────────────────────────────────────────────────────────────────────────

export function getCachedAssignments() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw); // { assignments, syncedAt }
  } catch { return null; }
}

export async function getAssignmentsFromFirestore(uid) {
  try {
    const snap = await getDocs(collection(_db, 'users', uid, 'assignments'));
    return snap.docs.map(d => ({
      id: d.id,
      ...d.data(),
      dueDate: d.data().dueDate?.toDate?.()?.toISOString() || null,
      aiGeneratedAt: d.data().aiGeneratedAt?.toDate?.()?.toISOString() || null,
    }));
  } catch (e) {
    console.warn('[CLASSROOM] Firestore read error:', e);
    return [];
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// ASSIGNMENT ACTIONS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Turn In an assignment on Google Classroom, then auto-mark DONE locally.
 * @param {string|null} uid
 * @param {object} assignment — must have courseId, id (courseWorkId), submissionId
 * @returns {{ success: boolean, error?: string }}
 */
export async function turnInAssignment(uid, assignment) {
  const token = getClassroomToken();
  if (!token) return { success: false, error: 'CLASSROOM_NOT_CONNECTED' };

  const { courseId, id: courseWorkId } = assignment;
  let   { submissionId } = assignment;

  // If submissionId missing from old cache, fetch it on-demand
  if (!submissionId) {
    try {
      const data = await apiGet(
        `/courses/${courseId}/courseWork/${courseWorkId}/studentSubmissions?userId=me&pageSize=1`,
        token
      );
      submissionId = (data.studentSubmissions || [])[0]?.id || null;
    } catch { /* ignore, will fail below */ }
  }

  if (!submissionId) return { success: false, error: 'NO_SUBMISSION_ID' };

  try {
    const res = await fetch(
      `${CLASSROOM_API}/courses/${courseId}/courseWork/${courseWorkId}/studentSubmissions/${submissionId}:turnIn`,
      {
        method:  'POST',
        headers: {
          Authorization:  `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }
    );

    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      return { success: false, error: 'CLASSROOM_TOKEN_EXPIRED' };
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      return { success: false, error: body?.error?.message || `HTTP ${res.status}` };
    }

    // Auto-mark DONE locally after successful Turn In
    await markAssignmentDone(uid, assignment.id);
    return { success: true };

  } catch (err) {
    console.error('[CLASSROOM] turnIn error:', err);
    return { success: false, error: err.message };
  }
}

export async function markAssignmentDone(uid, assignmentId) {

  try {
    if (uid) {
      await updateDoc(doc(_db, 'users', uid, 'assignments', assignmentId), {
        state: 'DONE',
      });
    }
    _patchCache(assignmentId, { state: 'DONE' });
    return true;
  } catch (e) {
    console.warn('[CLASSROOM] markDone error:', e);
    return false;
  }
}

export async function saveAISteps(uid, assignmentId, steps, summary = '', solutionBrief = '', reanalyzeCount = 0) {
  try {
    if (uid) {
      await updateDoc(doc(_db, 'users', uid, 'assignments', assignmentId), {
        aiSteps: steps,
        aiSummary: summary,
        aiSolutionBrief: solutionBrief,
        aiReanalyzeCount: reanalyzeCount,
        aiGeneratedAt: serverTimestamp(),
      });
    }
    _patchCache(assignmentId, { aiSteps: steps, aiSummary: summary, aiSolutionBrief: solutionBrief, aiReanalyzeCount: reanalyzeCount });
    return true;
  } catch (e) {
    console.warn('[CLASSROOM] saveAISteps error:', e);
    return false;
  }
}

export async function toggleAIStep(uid, assignmentId, stepIndex, assignments) {
  const a = assignments.find(x => x.id === assignmentId);
  if (!a) return;
  const steps = (a.aiSteps || []).map((s, i) =>
    i === stepIndex ? { ...s, done: !s.done } : s
  );
  await saveAISteps(uid, assignmentId, steps);
  return steps;
}

function _patchCache(assignmentId, patch) {
  const cache = getCachedAssignments();
  if (!cache) return;
  cache.assignments = cache.assignments.map(a =>
    a.id === assignmentId ? { ...a, ...patch } : a
  );
  localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
}

// ─────────────────────────────────────────────────────────────────────────────
// AI VIA GEMINI PROXY
// ─────────────────────────────────────────────────────────────────────────────

export async function generateAISteps(assignment) {
  try {
    const res = await fetch('/api/gemini-proxy', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title:       assignment.title,
        courseName:  assignment.courseName,
        description: assignment.description,
        dueDate:     assignment.dueDate,
        materials:   assignment.materials || [],
      }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.steps && data.steps.length > 0) {
        return {
          steps:         data.steps,
          summary:       data.summary       || '',
          solutionBrief: data.solutionBrief || '',
        };
      }
    }
  } catch (_) {
    // Falls through to direct OmniKey call
  }

  // Direct OmniKey Call (Local Dev / Fallback)
  const OMNIKEY_KEY      = 'omnikey-g-b38cd58ca65232bcbb5fe25d91b8d3c2c23ce30796b92906';
  const OMNIKEY_ENDPOINT = 'https://omnikey-ai-unified-key-manager.onrender.com/v1beta/models/auto:generateContent';

  let dueStr = 'soon';
  if (assignment.dueDate) {
    try {
      dueStr = new Date(assignment.dueDate).toLocaleDateString('en-IN', {
        day: 'numeric', month: 'short', year: 'numeric',
      });
    } catch { /* ignore */ }
  }

  const descBlock = assignment.description?.trim()
    ? `Description:\n${assignment.description.slice(0, 800)}`
    : 'Description: (not provided — infer from title and course)';

  const materialsBlock = (assignment.materials?.length > 0)
    ? `\nAttached Materials:\n${assignment.materials.slice(0, 5).map(m => `- ${m}`).join('\n')}`
    : '';

  const prompt = `You are an expert academic assistant helping Indian engineering students at BMU (BML Munjal University).

Assignment: "${assignment.title}"
Course: ${assignment.courseName || 'Engineering'}
Deadline: ${dueStr}
${descBlock}${materialsBlock}

Respond with a JSON object with exactly 3 keys:
1. "summary": 1-2 sentences — what exactly is being asked.
2. "solutionBrief": 2-3 sentences — specific approach, tools, concepts to use.
3. "steps": 4-6 actionable steps. Each: {"emoji":"1 emoji","text":"step ≤ 15 words"}.

Respond ONLY with valid JSON. No markdown, no code fences.`;

  const apiUrl = `${OMNIKEY_ENDPOINT}?key=${OMNIKEY_KEY}`;
  const gemRes = await fetch(apiUrl, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      systemInstruction: {
        parts: [{ text: 'You are an expert academic assistant for Indian engineering students. Always respond with valid JSON only. Never use markdown fences.' }],
      },
      generationConfig: { temperature: 0.6, maxOutputTokens: 900, topP: 0.9 },
    }),
  });

  if (!gemRes.ok) throw new Error(`AI error: ${gemRes.status}`);
  const data    = await gemRes.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';

  // Try full object format
  const objMatch = rawText.match(/\{[\s\S]*\}/);
  if (objMatch) {
    try {
      const parsed = JSON.parse(objMatch[0]);
      if (parsed.steps && Array.isArray(parsed.steps)) {
        return {
          steps:         parsed.steps.slice(0, 6).map(s => ({ emoji: String(s.emoji||'📌').slice(0,4), text: String(s.text||'').slice(0,150), done: false })),
          summary:       String(parsed.summary       || '').slice(0, 300),
          solutionBrief: String(parsed.solutionBrief || '').slice(0, 400),
        };
      }
    } catch { /* fall through */ }
  }

  // Fallback: old array format
  const jsonMatch = rawText.match(/\[[\s\S]*\]/);
  if (!jsonMatch) throw new Error('Invalid AI response format');
  const steps = JSON.parse(jsonMatch[0]);
  return {
    steps: (steps || []).slice(0, 6).map(s => ({
      emoji: String(s.emoji || '📌').slice(0, 4),
      text:  String(s.text  || '').slice(0, 150),
      done:  false,
    })),
    summary:       '',
    solutionBrief: '',
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// DATE HELPERS
// ─────────────────────────────────────────────────────────────────────────────

export function getDueDiff(dueDateStr) {
  if (!dueDateStr) return null;
  const diff = Math.ceil((new Date(dueDateStr) - new Date()) / 86400000);
  return diff;
}

export function formatDueLabel(dueDateStr) {
  const diff = getDueDiff(dueDateStr);
  if (diff === null)  return 'No deadline';
  if (diff < -1)      return `Overdue by ${Math.abs(diff)}d ⚠️`;
  if (diff === -1)    return 'Due yesterday ⚠️';
  if (diff === 0)     return 'Due TODAY 🔥';
  if (diff === 1)     return 'Due TOMORROW ⚡';
  if (diff <= 3)      return `Due in ${diff} days ⚡`;
  return `Due in ${diff} days`;
}

export function getDueColor(dueDateStr) {
  const diff = getDueDiff(dueDateStr);
  if (diff === null)  return 'var(--ink-mid)';
  if (diff < 0)       return '#E8392A';   // red  — overdue
  if (diff === 0)     return '#E8392A';   // red  — today
  if (diff <= 2)      return '#f59e0b';   // amber — very soon
  return 'var(--blue-mid)';              // blue  — comfortable
}

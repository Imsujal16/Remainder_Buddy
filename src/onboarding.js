/**
 * OnboardingGuide Component
 * 5-step interactive onboarding with comic panel layout and sprite guide.
 *
 * Steps:
 *   0 — Welcome          (upside_down sprite)
 *   1 — How it works     (swing1 sprite)
 *   2 — Load Timetable   (crouch sprite) ← File upload + dynamic section picker
 *   3 — Install PWA      (swing1 sprite) — OS-aware instructions
 *   4 — Allow notifs     (swing2 sprite)
 */

import { renderSprite, transitionSprite } from './sprite.js';
import { requestNotificationPermission, renderToast } from './notifications.js';
import { parseXLSX, detectSubjectsForSection } from './xlsx-parser.js';
import { requestFCMToken, requestFCMTokenFresh, saveTimetableToFirestore, initForegroundMessages } from './firebase-config.js';
import { playNavigationSound, playStepVoiceover, stopStepVoiceover } from './sound.js';

/* Tracks user name / alias */
let _userName        = localStorage.getItem('user_name') || '';
/* Tracks which section was picked during onboarding */
let chosenSection = null;
/* Timetable + sections parsed during onboarding */
let _parsedTimetable = [];
let _parsedSections  = [];
/* Subject selection — null means "use all subjects" */
let _chosenSubjects  = null;
/* Tracks active typewriter animation timer */
let currentTypewriterTimer = null;
/* Keyword highlighter for glowing neon text */
function highlightKeywords(text) {
  if (!text) return '';
  return text
    .replace(/(spider-sense)/gi, '<span class="hl-glow">$1</span>')
    .replace(/(smart reminders)/gi, '<span class="hl-glow">$1</span>')
    .replace(/(subject, room & time slot)/gi, '<span class="hl-glow">$1</span>')
    .replace(/(10 minutes before)/gi, '<span class="hl-glow">$1</span>')
    .replace(/(\.xlsx file)/gi, '<span class="hl-glow">$1</span>')
    .replace(/(minors)/gi, '<span class="hl-glow">$1</span>')
    .replace(/(home screen)/gi, '<span class="hl-glow">$1</span>');
}

function applyTypewriter(element, fullText, speed = 18) {
  if (currentTypewriterTimer) {
    clearInterval(currentTypewriterTimer);
    currentTypewriterTimer = null;
  }

  element.innerHTML = '<span class="typewriter-text"></span><span class="typewriter-cursor"></span>';
  const textSpan = element.querySelector('.typewriter-text');
  const cursorSpan = element.querySelector('.typewriter-cursor');

  let index = 0;

  function finishInstantly() {
    if (currentTypewriterTimer) {
      clearInterval(currentTypewriterTimer);
      currentTypewriterTimer = null;
    }
    textSpan.innerHTML = highlightKeywords(fullText);
    if (cursorSpan && cursorSpan.parentNode) cursorSpan.remove();
  }

  const bubble = element.closest('.cinema-glass-speech') || element.closest('.speech-bubble');
  if (bubble) {
    bubble.title = "Click to reveal full text instantly";
    bubble.style.cursor = 'pointer';
    bubble.onclick = (e) => {
      if (e.target.closest('#ob-replay-voice') || e.target.closest('.replay-btn-small')) return;
      finishInstantly();
    };
  }

  currentTypewriterTimer = setInterval(() => {
    index++;
    const currentSlice = fullText.slice(0, index);
    textSpan.innerHTML = highlightKeywords(currentSlice);
    if (index >= fullText.length) {
      clearInterval(currentTypewriterTimer);
      currentTypewriterTimer = null;
      setTimeout(() => {
        if (cursorSpan && cursorSpan.parentNode) cursorSpan.remove();
      }, 2000);
    }
  }, speed);
}

const STEPS = [
  {
    // Step 0 — Welcome: classic hero web-swing arrival (NEW)
    sprite: 'sp_swing_classic',
    anim: 'animate-swing-slow',
    bgGradient: 'linear-gradient(170deg, #c8e6ff 0%, #f0d0d0 50%, #ffe0c0 100%)',
    captionColor: 'blue',
    caption: 'ISSUE #1',
    actionWord: 'THWIP!',
    actionClass: '',
    bubbleText: 'Hey there! Your schedule is a mess — but I\'ve got spider-sense! Drop in your timetable and I\'ll web-sling your schedule into smart reminders!',
    nextLabel: 'YEAH, LET\'S GO! →',
  },
  {
    // Step 1 — How it works
    sprite: 'crouch',
    anim: 'animate-bounce',
    bgGradient: 'linear-gradient(160deg, #ffecd2 0%, #fcb69f 100%)',
    captionColor: 'red',
    caption: 'HOW IT WORKS',
    actionWord: 'POW!',
    actionClass: 'red',
    bubbleText: 'I parse every subject, room & time slot from your batch timetable → and fire a reminder 10 minutes before each class. No more lates!',
    nextLabel: 'NICE! LOAD MY TT →',
  },
  {
    // Step 2 — Load Timetable: thinking pose = "let me scan your schedule" (NEW)
    sprite: 'sp_thinking',
    anim: 'animate-float',
    bgGradient: 'linear-gradient(160deg, #e8f5e9 0%, #fffde7 60%, #fff3e0 100%)',
    captionColor: 'blue',
    caption: 'LOAD TIMETABLE',
    actionWord: 'CHOOSE!',
    actionClass: 'blue',
    bubbleText: 'Drop your timetable .xlsx file below — I\'ll auto-detect all sections and you pick yours!',
    nextLabel: 'LOCKED IN! →',
    isClassStep: true,
  },
  {
    // Step 3 — My Subjects: leaping = excited to customise (NEW)
    sprite: 'sp_leap',
    anim: 'animate-bounce',
    bgGradient: 'linear-gradient(160deg, #f3e5f5 0%, #e8eaf6 60%, #e3f2fd 100%)',
    captionColor: 'blue',
    caption: 'MY SUBJECTS',
    actionWord: 'PICK!',
    actionClass: 'blue',
    bubbleText: 'Toggle OFF subjects you don\'t attend — like minors or electives you haven\'t chosen. Everything else stays ON by default!',
    nextLabel: 'SORTED! ALL SET! →',
    isSubjectStep: true,
  },
  {
    // Step 4 — Install: swinging on web
    sprite: 'swing2',
    anim: 'animate-float',
    bgGradient: 'linear-gradient(160deg, #d4e8ff 0%, #ffe0f5 100%)',
    captionColor: 'blue',
    caption: 'INSTALL ME!',
    actionWord: 'BAM!',
    actionClass: 'blue',
    bubbleText: 'Add me to your home screen for full power — works offline too!',
    nextLabel: 'DONE → NOTIFICATIONS',
    isInstallStep: true,
  },
  {
    // Step 5 — Notifications: shooting web mid-air = firing push reminders (NEW)
    sprite: 'sp_action',
    anim: 'animate-float',
    bgGradient: 'linear-gradient(160deg, #fff9c4 0%, #ffe082 60%, #ffb74d 100%)',
    captionColor: 'red',
    caption: 'FINAL STEP!',
    actionWord: 'ZAP!',
    actionClass: '',
    bubbleText: 'Allow notifications so I can ping you 10 minutes before every class — even when you\'re busy doom-scrolling!',
    nextLabel: '🔔 ALLOW NOTIFICATIONS',
    isNotifStep: true,
  },
];

/* ── Detect platform for install instructions ── */
function detectPlatform() {
  const ua = navigator.userAgent;
  const isIOS = /iP(hone|od|ad)/.test(ua);
  const isAndroid = /Android/.test(ua);
  const isSafari = /Safari/.test(ua) && !/Chrome/.test(ua);
  const isChrome = /Chrome/.test(ua);
  if (isIOS && isSafari) return 'ios-safari';
  if (isIOS && isChrome) return 'ios-chrome';
  if (isAndroid && isChrome) return 'android-chrome';
  if (isAndroid) return 'android-other';
  return 'desktop';
}

function getInstallInstructions() {
  const platform = detectPlatform();
  const instructions = {
    'ios-safari': [
      { icon: '🌐', text: 'Open this page in <strong>Safari</strong> (required for iOS)' },
      { icon: '📤', text: 'Tap the <strong>Share</strong> button at the bottom of the screen' },
      { icon: '➕', text: 'Scroll down and tap <strong>"Add to Home Screen"</strong>' },
      { icon: '✅', text: 'Tap <strong>Add</strong> — Spider-Sense is on your home screen!' },
    ],
    'ios-chrome': [
      { icon: '⚠️', text: '<strong>On iOS, use Safari</strong> to install PWAs. Open this URL in Safari.' },
      { icon: '📤', text: 'Then tap <strong>Share → Add to Home Screen</strong>' },
    ],
    'android-chrome': [
      { icon: '⋮', text: 'Tap the <strong>3-dot menu</strong> in Chrome (top right)' },
      { icon: '➕', text: 'Tap <strong>"Add to Home Screen"</strong> or <strong>"Install App"</strong>' },
      { icon: '✅', text: 'Tap <strong>Install</strong> — Spider-Sense is now on your home screen!' },
    ],
    'android-other': [
      { icon: '🌐', text: 'Open this page in <strong>Chrome for Android</strong> for best results' },
      { icon: '⋮', text: 'Tap the <strong>3-dot menu → Add to Home Screen</strong>' },
    ],
    'desktop': [
      { icon: '🖥️', text: 'On Chrome/Edge: click the <strong>install icon (⊕)</strong> in the address bar' },
      { icon: '📱', text: 'Or open on your <strong>phone</strong> for the best experience!' },
    ],
  };
  return { platform, steps: instructions[platform] || instructions['desktop'] };
}

function renderInstallPanel() {
  const { platform, steps } = getInstallInstructions();
  const platformLabels = {
    'ios-safari': '🍎 iOS Safari',
    'ios-chrome': '🍎 iOS Chrome',
    'android-chrome': '🤖 Android Chrome',
    'android-other': '🤖 Android',
    'desktop': '🖥️ Desktop',
  };
  return `
    <div class="caption-box blue mt-2" style="font-size:0.7rem">
      DETECTED: ${platformLabels[platform] || 'BROWSER'}
    </div>
    <div class="mt-3" style="display:flex;flex-direction:column;gap:8px;">
      ${steps.map((s, i) => `
        <div class="install-step animate-panel" style="animation-delay:${i * 0.1}s">
          <div class="install-step-num">${i + 1}</div>
          <div class="font-comic" style="font-size:0.85rem;line-height:1.4">${s.icon} ${s.text}</div>
        </div>
      `).join('')}
    </div>
  `;
}

/* ── Timetable Upload + Dynamic Section Picker Panel ── */
function renderTimetableUploadPanel() {
  const hasFile = _parsedSections.length > 0;

  return `
    <!-- Name Input -->
    <div style="margin-top:4px;">
      <label class="ob-name-label">
        🦸 YOUR NAME / HERO ALIAS <span style="color:var(--red)">*</span>:
      </label>
      <input
        type="text"
        id="ob-name-input"
        placeholder="Enter your name (e.g. Sujal) - REQUIRED"
        value="${_userName}"
      >
    </div>

    <!-- File drop zone -->
    <div id="ob-upload-zone" class="${hasFile ? 'file-loaded' : ''}" style="${hasFile ? 'opacity:0.9;pointer-events:none;' : ''}">
      <div class="ob-drop-icon" style="font-size:${hasFile ? '1.2rem' : '1.9rem'}">📁</div>
      <div class="ob-drop-title">
        ${hasFile ? `✅ FILE LOADED (${_parsedSections.length} Sections)` : 'DROP .XLSX HERE'}
      </div>
      ${!hasFile ? `
        <div class="ob-drop-sub">
          or tap to browse · .xlsx / .xls
        </div>
      ` : ''}
      <input type="file" id="ob-file-input" accept=".xlsx,.xls" style="display:none">
    </div>

    <!-- Parse status -->
    <div id="ob-parse-status" style="margin-top:8px;font-size:0.78rem;text-align:center;"></div>

    <!-- Dynamic section grid — shown after file is parsed -->
    ${hasFile ? `
      <div style="margin-top:10px;">
        <div class="font-bangers" style="font-size:0.88rem;letter-spacing:0.08em;margin-bottom:6px;text-align:center;color:#F5E642;">
          PICK YOUR SECTION:
        </div>
        <div id="ob-section-grid" style="
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        ">
          ${_parsedSections.map((sec) => {
            const isSelected = chosenSection === sec;
            return `
              <button
                class="class-pick-btn ${isSelected ? 'selected' : ''}"
                data-section-id="${sec}"
              >
                ${sec}
                ${isSelected ? '<br><span style="font-size:0.6rem;letter-spacing:0.1em;color:#F5E642;">✓ SELECTED</span>' : ''}
              </button>
            `;
          }).join('')}
        </div>
        ${chosenSection ? `
          <div class="caption-box blue mt-3" style="font-size:0.75rem;text-align:center;width:100%;border-radius:6px;">
            ✅ SELECTED: ${chosenSection}
          </div>
        ` : `
          <div class="font-comic mt-3" style="font-size:0.8rem;color:#F5E642;font-weight:700;text-align:center">
            ↑ Tap your section above!
          </div>
        `}
      </div>
    ` : ''}
  `;
}

/* —— Subject Selection Panel —— */
function renderSubjectPickerPanel() {
  if (!_parsedTimetable.length || !chosenSection) {
    return `<div class="font-comic mt-3" style="font-size:0.85rem;text-align:center;color:#aaa">Upload a timetable and pick your section first!</div>`;
  }

  const subjects = detectSubjectsForSection(_parsedTimetable, chosenSection);
  if (!subjects.length) {
    return `<div class="font-comic mt-3" style="font-size:0.85rem;text-align:center;color:#aaa">No subjects found. Tap Next to continue.</div>`;
  }

  // Initialise defaults if not yet set
  if (!_chosenSubjects) {
    _chosenSubjects = [];
    for (const s of subjects) {
      if (s.type === 'subject' && s.defaultOn) {
        _chosenSubjects.push(s.subject);
      }
      // choice_group: default is NONE — student must explicitly pick one
    }
    localStorage.setItem('chosen_subjects', JSON.stringify(_chosenSubjects));
  }

  const activeCount  = subjects.filter(s => s.type === 'subject' && _chosenSubjects.includes(s.subject)).length;
  const groupCount   = subjects.filter(s => s.type === 'choice_group').length;

  return `
    <div style="margin-top:4px;">
      <div class="font-comic" style="font-size:0.76rem;color:#aaa;margin-bottom:10px;line-height:1.4;">
        Toggle OFF subjects you don't attend. For <strong>elective slots</strong> — pick the ONE you're enrolled in, or tap <strong>NONE</strong> if you attend neither.
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${subjects.map(s => {

          /* ── Regular toggle subject ── */
          if (!s.type || s.type === 'subject') {
            const isOn = _chosenSubjects.includes(s.subject);
            let tag = '';
            if (s.isMinor)    tag = `<span style="background:var(--red);color:white;font-size:0.55rem;padding:1px 5px;border:1px solid #111;border-radius:3px;margin-left:6px;letter-spacing:0.08em">MINOR</span>`;
            else if (s.isOE)  tag = `<span style="background:var(--yellow);color:#111;font-size:0.55rem;padding:1px 5px;border:1px solid #111;border-radius:3px;margin-left:6px;letter-spacing:0.08em">OE</span>`;
            else if (s.isMDC) tag = `<span style="background:var(--yellow);color:#111;font-size:0.55rem;padding:1px 5px;border:1px solid #111;border-radius:3px;margin-left:6px;letter-spacing:0.08em">MDC</span>`;
            return `
              <div class="subject-toggle ${isOn ? 'active-subject' : ''}"
                   data-subj="${s.subject.replace(/"/g, '&quot;')}">
                <span style="font-size:1.2rem;flex-shrink:0">${isOn ? '✅' : '⬜'}</span>
                <div style="flex:1;min-width:0;">
                  <div class="font-bangers" style="font-size:0.95rem;letter-spacing:0.04em;color:${isOn ? '#F5E642' : '#ffffff'}">
                    ${s.subject}${tag}
                  </div>
                  ${s.rawCell && s.rawCell !== s.subject ? `
                    <div class="font-comic" style="font-size:0.68rem;color:${isOn ? 'rgba(255,255,255,0.75)' : '#888'};margin-top:2px;word-break:break-word;overflow-wrap:anywhere">
                      ${s.rawCell}
                    </div>
                  ` : ''}
                </div>
              </div>
            `;
          }

          /* ── Elective choice group ── */
          if (s.type === 'choice_group') {
            const currentPick = s.choices.find(c => _chosenSubjects.includes(c)) || null;
            const encodedChoices = JSON.stringify(s.choices).replace(/"/g, '&quot;');
            const noneActive = currentPick === null;
            return `
              <div class="elective-group-card">
                <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">
                  <span style="font-size:0.65rem;background:#E8392A;color:#fff;padding:2px 7px;font-family:Bangers,cursive;letter-spacing:0.1em;border-radius:3px;">ELECTIVE SLOT</span>
                  <span class="font-comic" style="font-size:0.72rem;color:#aaa">— pick ONE or NONE:</span>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;">
                  ${s.choices.map(c => {
                    const picked = c === currentPick;
                    return `
                      <button class="choice-btn ${picked ? 'selected' : ''}"
                              data-group-choices="${encodedChoices}"
                              data-choice="${c.replace(/"/g,'&quot;')}">${c}</button>
                    `;
                  }).join('')}
                  <button class="choice-btn ${noneActive ? 'none-selected' : ''}"
                          data-group-choices="${encodedChoices}"
                          data-choice="__none__">NONE</button>
                </div>
                <div class="font-comic" style="font-size:0.65rem;color:#777;margin-top:6px;word-break:break-word">${s.rawCell}</div>
              </div>
            `;
          }

          return '';
        }).join('')}
      </div>
      <div class="caption-box blue mt-3" style="font-size:0.72rem;text-align:center;border-radius:6px;width:100%;">
        ${activeCount} subject${activeCount !== 1 ? 's' : ''}${(() => {
          const totalGroups  = subjects.filter(s => s.type === 'choice_group').length;
          const pickedGroups = subjects.filter(s => s.type === 'choice_group' && s.choices.some(c => _chosenSubjects.includes(c))).length;
          return totalGroups ? ` · ${pickedGroups}/${totalGroups} elective${totalGroups !== 1 ? 's' : ''} chosen` : '';
        })()} active
      </div>
    </div>
  `;
}

/* —— State —— */
let currentStep = 0;
let onComplete = null;
let _container = null;
let playedVoiceovers = new Set(); // tracks which step voiceovers have already played

export function initOnboarding(container, completeCb) {
  const wrapper = document.getElementById('comic-page-wrapper');
  if (wrapper) wrapper.classList.add('onboarding-mode');

  onComplete = completeCb;
  _container = container;
  currentStep = 0;
  playedVoiceovers = new Set(); // reset so fresh run replays all voiceovers
  chosenSection = localStorage.getItem('selected_section') || null;

  // Restore already-parsed timetable if available (e.g. user refreshed mid-onboarding)
  try {
    const saved = localStorage.getItem('timetable_sections');
    if (saved) _parsedSections = JSON.parse(saved);
    const savedTT = localStorage.getItem('timetable_data') || localStorage.getItem('timetable');
    if (savedTT) _parsedTimetable = JSON.parse(savedTT);
    const savedCS = localStorage.getItem('chosen_subjects');
    if (savedCS) _chosenSubjects = JSON.parse(savedCS);
  } catch (_) { /* ignore */ }

  renderStep(container, currentStep);
}

function renderStep(container, stepIndex) {
  const step = STEPS[stepIndex];
  const isLast = stepIndex === STEPS.length - 1;

  // Next button disabled if class step and no section chosen yet
  const nextDisabled = step.isClassStep && (!chosenSection || !_parsedSections.length);

  container.innerHTML = `
    <div class="screen active" id="onboarding-screen">

      <!-- Action lines -->
      <div class="action-lines"></div>

      <!-- Top Cinema Hero Stage -->
      <div class="cinema-stage">
        <!-- Multi-layer web radar & crosshairs -->
        <div class="web-radar-ring-outer"></div>
        <div class="web-radar-ring-inner"></div>
        <div class="web-crosshair-h"></div>
        <div class="web-crosshair-v"></div>

        <!-- Top Ribbon Bar -->
        <div class="top-ribbon-bar">
          <div class="cinema-badge-pill">
            <span>⚡</span>
            <span>${step.caption}</span>
          </div>
          <div class="page-indicator">PG ${stepIndex + 1} / ${STEPS.length}</div>
        </div>

        <!-- Action Word Burst -->
        <div class="action-burst-neon">${step.actionWord}</div>

        <!-- Sprite Stage -->
        <div class="sprite-stage" id="sprite-zone"></div>
      </div>

      <!-- Content Stage -->
      <div class="content-stage">
        <!-- Dark Glass Speech Bubble with Comic Pointer -->
        <div class="cinema-glass-speech">
          <div class="speech-header-row">
            <div class="spidey-title">
              <span style="font-size:1.1rem;">🕷️</span>
              <span>SPIDER-MAN</span>
              <span style="background:#E8392A;color:#fff;font-size:0.65rem;padding:1px 5px;border-radius:3px;letter-spacing:0.06em;">GUIDE</span>
            </div>
            <div class="live-audio-pill">
              <span class="live-dot-pulse"></span>
              <span>LIVE VOICE</span>
            </div>
          </div>

          <div class="bubble-body-text bubble-text-target"></div>

          <button class="replay-btn-small" id="ob-replay-voice" title="Replay Spidey's voiceover">
            <span>🔄</span> REPLAY
          </button>
        </div>

        <!-- Install instructions -->
        ${step.isInstallStep ? renderInstallPanel() : ''}

        <!-- Timetable upload + section picker -->
        ${step.isClassStep ? renderTimetableUploadPanel() : ''}

        <!-- Subject selection -->
        ${step.isSubjectStep ? renderSubjectPickerPanel() : ''}

        <!-- Cinema Bottom Dock (Milestones + CTA) -->
        <div class="cinema-bottom-dock">
          <!-- Glowing Milestone Progress Nodes -->
          <div class="milestone-track">
            ${STEPS.map((_, i) => `
              <div class="track-node ${i < stepIndex ? 'done' : i === stepIndex ? 'active' : ''}"></div>
            `).join('')}
          </div>

          <!-- Navigation buttons -->
          <div style="display:flex;gap:10px;align-items:center;">
            ${stepIndex > 0 ? `<button class="btn-cinema-back" id="ob-back">← BACK</button>` : ''}
            <button class="btn-cinema-cta ${isLast ? 'red' : ''}" id="ob-next"
                    style="flex:1${nextDisabled ? ';opacity:0.4;cursor:not-allowed;filter:grayscale(0.6)' : ''}"
                    ${nextDisabled ? 'disabled' : ''}>
              ${step.nextLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  // Render sprite
  const spriteZone = container.querySelector('#sprite-zone');
  renderSprite(spriteZone, step.sprite, { anim: step.anim, enter: true });

  // ── Voiceover + synced subtitle typewriter ──
  // playStepVoiceover holds the onReady callback until audio actually starts.
  // When audio starts, onReady(duration) fires and we begin typing at the synced speed.
  // This ensures voice and text always start at the SAME moment.
  const bubbleTarget = container.querySelector('.bubble-text-target');
  if (bubbleTarget) {
    const ls = document.getElementById('loading-screen');
    const isLoadingVisible = ls && document.body.contains(ls) && !ls.classList.contains('fade-out');
    const startDelay = isLoadingVisible ? 1000 : 0;

    const startVoiceoverAndTypewriter = () => {
      if (playedVoiceovers.has(stepIndex)) {
        // Already played — just run typewriter at default speed (no audio repeat)
        applyTypewriter(bubbleTarget, step.bubbleText);
        return;
      }

      // Show a tap-to-begin hint while waiting for the user's first gesture.
      // applyTypewriter() will replace this when onReady fires.
      bubbleTarget.innerHTML = `
        <span style="display:flex;align-items:center;gap:8px;opacity:0.7;font-style:italic;font-size:0.95em;">
          <span style="font-size:1.3em;animation:pulse 1.2s ease-in-out infinite;">🎙️</span>
          <span>Tap anywhere to begin…</span>
        </span>`;


      const onAudioActuallyPlayed = () => { playedVoiceovers.add(stepIndex); };

      playStepVoiceover(stepIndex, (audioDuration) => {
        if (!bubbleTarget || !bubbleTarget.ownerDocument.contains(bubbleTarget)) return;

        if (audioDuration) {
          // Audio playing — sync typewriter speed to audio duration
          playedVoiceovers.add(stepIndex);
          const speed = Math.max(8, Math.floor((audioDuration * 900) / step.bubbleText.length));
          applyTypewriter(bubbleTarget, step.bubbleText, speed);
        } else {
          // 12-second fallback fired (user never interacted) — show text at default speed
          applyTypewriter(bubbleTarget, step.bubbleText);
        }
      }, onAudioActuallyPlayed);
    };

    if (startDelay > 0) {
      setTimeout(startVoiceoverAndTypewriter, startDelay);
    } else {
      startVoiceoverAndTypewriter();
    }
  }

  // ── Replay voiceover button ──
  const replayBtn = container.querySelector('#ob-replay-voice');
  if (replayBtn) {
    replayBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      stopStepVoiceover();
      if (currentTypewriterTimer) {
        clearInterval(currentTypewriterTimer);
        currentTypewriterTimer = null;
      }
      playStepVoiceover(stepIndex, (audioDuration) => {
        if (!bubbleTarget || !bubbleTarget.ownerDocument.contains(bubbleTarget)) return;
        if (audioDuration) {
          const speed = Math.max(8, Math.floor((audioDuration * 900) / step.bubbleText.length));
          applyTypewriter(bubbleTarget, step.bubbleText, speed);
        } else {
          applyTypewriter(bubbleTarget, step.bubbleText);
        }
      });
    });
  }



  // ── Wire upload zone ──
  if (step.isClassStep) {
    const uploadZone = container.querySelector('#ob-upload-zone');
    const fileInput  = container.querySelector('#ob-file-input');
    const statusEl   = container.querySelector('#ob-parse-status');

    if (uploadZone && fileInput) {
      uploadZone.addEventListener('click', () => fileInput.click());

      uploadZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        uploadZone.style.background = '#fffde7';
      });
      uploadZone.addEventListener('dragleave', () => {
        uploadZone.style.background = 'var(--white)';
      });
      uploadZone.addEventListener('drop', (e) => {
        e.preventDefault();
        uploadZone.style.background = 'var(--white)';
        if (e.dataTransfer.files[0]) handleTimetableFile(e.dataTransfer.files[0]);
      });

      fileInput.addEventListener('change', (e) => {
        if (e.target.files[0]) handleTimetableFile(e.target.files[0]);
      });
    }

    // Name input listener
    const nameInput = container.querySelector('#ob-name-input');
    if (nameInput) {
      nameInput.addEventListener('input', (e) => {
        _userName = e.target.value;
        localStorage.setItem('user_name', _userName);
        if (_userName.trim()) {
          nameInput.style.borderColor = 'var(--ink)';
        }
      });
    }

    // Section picker clicks
    container.querySelectorAll('.class-pick-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        playNavigationSound();
        chosenSection = btn.dataset.sectionId;
        localStorage.setItem('selected_section', chosenSection);
        renderStep(container, stepIndex);
      });
    });

    async function handleTimetableFile(file) {
      if (statusEl) {
        statusEl.textContent = '⏳ Parsing timetable...';
        statusEl.style.color = 'var(--ink-mid)';
      }

      try {
        const buf = await file.arrayBuffer();
        const { sections, timetable } = await parseXLSX(buf);

        _parsedSections  = sections;
        _parsedTimetable = timetable;

        // Persist so dashboard can read it
        localStorage.setItem('timetable_sections', JSON.stringify(sections));
        localStorage.setItem('timetable_data',      JSON.stringify(timetable));

        // Auto-select if only one section
        if (sections.length === 1) {
          chosenSection = sections[0];
          localStorage.setItem('selected_section', chosenSection);
        }

        if (statusEl) {
          statusEl.textContent = `✅ Found ${sections.length} section(s) · ${timetable.length} time slots`;
          statusEl.style.color = '#2E7D32';
        }

        // Re-render to show section grid
        renderStep(container, stepIndex);

      } catch (err) {
        console.error('[THWIP] Onboarding parse error:', err);
        if (statusEl) {
          statusEl.textContent = `❌ ${err.message || 'Could not read this file. Make sure it is the correct timetable.'}`;
          statusEl.style.color = 'var(--red)';
        }
      }
    }
  }

  // —— Wire subject toggles ——
  if (step.isSubjectStep) {
    // Regular toggle subjects
    container.querySelectorAll('.subject-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        playNavigationSound();
        const subj = btn.dataset.subj;
        if (!_chosenSubjects) _chosenSubjects = [];
        if (_chosenSubjects.includes(subj)) {
          _chosenSubjects = _chosenSubjects.filter(s => s !== subj);
        } else {
          _chosenSubjects.push(subj);
        }
        localStorage.setItem('chosen_subjects', JSON.stringify(_chosenSubjects));
        renderStep(container, stepIndex);
      });
    });

    // Elective choice group buttons — pick ONE or NONE per group
    container.querySelectorAll('.choice-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        playNavigationSound();
        let groupChoices;
        try { groupChoices = JSON.parse(btn.dataset.groupChoices); } catch { return; }
        const picked = btn.dataset.choice;
        if (!_chosenSubjects) _chosenSubjects = [];
        // Remove any existing pick from this group
        _chosenSubjects = _chosenSubjects.filter(s => !groupChoices.includes(s));
        // Only add a subject if it's not NONE
        if (picked !== '__none__') {
          _chosenSubjects.push(picked);
        }
        localStorage.setItem('chosen_subjects', JSON.stringify(_chosenSubjects));
        renderStep(container, stepIndex);
      });
    });
  }

  // Back button
  const backBtn = container.querySelector('#ob-back');
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      playNavigationSound();
      currentStep--;
      transitionAndRender(container, currentStep);
    });
  }

  // Next button
  const nextBtn = container.querySelector('#ob-next');
  if (nextBtn) {
    nextBtn.addEventListener('click', async () => {
      playNavigationSound();

      // Guard: Name + class step must have a selection + file loaded
      if (step.isClassStep) {
        if (!_userName || !_userName.trim()) {
          renderToast('Name required!', 'Please enter your name before proceeding 🦸‍♂️', '⚠️', 4000);
          const nameInput = container.querySelector('#ob-name-input');
          if (nameInput) {
            nameInput.style.borderColor = 'var(--red)';
            nameInput.focus();
          }
          return;
        }
        if (!chosenSection || !_parsedSections.length) {
          renderToast('Upload first!', 'Drop your timetable file and pick your section 👆', '🕷️', 3000);
          return;
        }
      }

      // Notification step: request permission + arm FCM push to Firestore
      if (step.isNotifStep) {
        nextBtn.disabled = true;
        nextBtn.textContent = 'SETTING UP...';

        const result = await requestNotificationPermission();

        if (result === 'granted' || result === 'denied') {
          if (result === 'granted') {
            renderToast('THWIP! 🕷️', 'Notifications enabled! Arming push reminders...', '🔔', 3000);
          } else {
            renderToast('Uh oh!', 'Notifications blocked — enable in browser settings. Proceeding anyway.', '⚠️', 5000);
          }

          // ✨ THE CRITICAL STEP: Save timetable to Firestore so the cron knows
          // about this user. This MUST run regardless of notification permission,
          // and MUST run even on Safari where requestFCMToken() returns null.
          if (_parsedTimetable.length && chosenSection) {
            try {
              nextBtn.textContent = 'SAVING...';
              let fcmToken = null;
              try { fcmToken = await requestFCMTokenFresh(); } catch (_) {}

              if (fcmToken) {
                localStorage.setItem('fcm_token', fcmToken);
                initForegroundMessages(renderToast);
              }

              // Fall back to dev_ if FCM unavailable (Safari, blocked, etc.)
              const saveKey = fcmToken
                || localStorage.getItem('fcm_token')
                || localStorage.getItem('device_id')
                || (() => {
                  const id = 'dev_' + Math.random().toString(36).slice(2) + Date.now();
                  localStorage.setItem('device_id', id);
                  return id;
                })();

              await saveTimetableToFirestore(saveKey, chosenSection, _parsedTimetable, _chosenSubjects, _userName);

              if (fcmToken && result === 'granted') {
                renderToast('🔔 ALL SYSTEMS GO!', "Push reminders armed! You'll get a ping 10 min before every class.", '✅', 5000);
              }
            } catch (fcmErr) {
              console.warn('[THWIP] Firestore save during onboarding failed:', fcmErr);
            }
          }

          finishOnboarding();
        } else {
          nextBtn.disabled = false;
          nextBtn.textContent = step.nextLabel;
        }
        return;
      }

      // Advance
      if (stepIndex < STEPS.length - 1) {
        currentStep++;
        transitionAndRender(container, currentStep);
      } else {
        finishOnboarding();
      }
    });
  }
}

function transitionAndRender(container, stepIndex) {
  const screen = container.querySelector('#onboarding-screen');
  if (screen) {
    screen.style.transition = 'opacity 0.25s ease';
    screen.style.opacity = '0';
    setTimeout(() => renderStep(container, stepIndex), 260);
  } else {
    renderStep(container, stepIndex);
  }
}

function finishOnboarding() {
  stopStepVoiceover(); // stop any playing voiceover before leaving onboarding
  const wrapper = document.getElementById('comic-page-wrapper');
  if (wrapper) wrapper.classList.remove('onboarding-mode');
  localStorage.setItem('pwa_onboarded', 'true');
  localStorage.setItem('hasCompletedOnboarding', 'true');
  if (_chosenSubjects) localStorage.setItem('chosen_subjects', JSON.stringify(_chosenSubjects));
  // Activate 1-time tab guide tour for newly onboarded user
  localStorage.setItem('tab_tour_active', 'true');
  ['today', 'week', 'vault', 'community', 'tasks', 'upload', 'profile'].forEach(t => {
    localStorage.removeItem(`tab_guide_seen_${t}`);
  });
  if (typeof onComplete === 'function') onComplete({ selectedSection: chosenSection });
}

/* Export chosen section so app.js can read it */
export function getChosenSection() { return chosenSection; }

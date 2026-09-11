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
    textSpan.textContent = fullText;
    if (cursorSpan) cursorSpan.remove();
  }

  const bubble = element.closest('.speech-bubble');
  if (bubble) {
    bubble.title = "Click to reveal full text instantly";
    bubble.style.cursor = 'pointer';
    bubble.onclick = () => finishInstantly();
  }

  currentTypewriterTimer = setInterval(() => {
    index++;
    textSpan.textContent = fullText.slice(0, index);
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
    <div style="margin-top:8px;">
      <label class="font-bangers" style="font-size:0.85rem;letter-spacing:0.06em;display:block;margin-bottom:4px;color:var(--ink);">
        YOUR NAME / HERO ALIAS <span style="color:var(--red)">*</span>:
      </label>
      <input
        type="text"
        id="ob-name-input"
        placeholder="Enter your name (e.g. Sujal) - REQUIRED"
        value="${_userName}"
        style="
          width: 100%;
          padding: 8px 12px;
          border: 3px solid var(--ink);
          border-radius: 6px;
          background: var(--white);
          font-family: 'Comic Neue', cursive, sans-serif;
          font-weight: 700;
          font-size: 0.9rem;
          box-shadow: 3px 3px 0 var(--ink);
          box-sizing: border-box;
          outline: none;
        "
      >
    </div>

    <!-- File drop zone -->
    <div id="ob-upload-zone" style="
      border: 3px dashed var(--ink);
      background: var(--white);
      border-radius: 6px;
      padding: 16px 10px;
      text-align: center;
      cursor: pointer;
      margin-top: 10px;
      transition: background 0.15s;
      ${hasFile ? 'opacity:0.6;pointer-events:none;' : ''}
    ">
      <div style="font-size:2rem">📁</div>
      <div class="font-bangers" style="font-size:1rem;letter-spacing:0.06em;margin-top:4px">
        ${hasFile ? '✅ FILE LOADED!' : 'DROP .XLSX HERE'}
      </div>
      <div class="font-comic" style="font-size:0.72rem;color:var(--ink-mid);margin-top:2px">
        ${hasFile ? `Found ${_parsedSections.length} section(s)` : 'or tap to browse · .xlsx / .xls'}
      </div>
      <input type="file" id="ob-file-input" accept=".xlsx,.xls" style="display:none">
    </div>

    <!-- Parse status -->
    <div id="ob-parse-status" style="margin-top:8px;font-size:0.78rem;text-align:center;"></div>

    <!-- Dynamic section grid — shown after file is parsed -->
    ${hasFile ? `
      <div style="margin-top:10px;">
        <div class="font-bangers" style="font-size:0.85rem;letter-spacing:0.08em;margin-bottom:6px;text-align:center">
          PICK YOUR SECTION:
        </div>
        <div id="ob-section-grid" style="
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        ">
          ${_parsedSections.map((sec, i) => {
            const COLORS = ['#E8392A','#1565C0','#6A1B9A','#2E7D32','#E65100','#880E4F','#004D40','#37474F','#4E342E','#283593'];
            const color = COLORS[i % COLORS.length];
            const isSelected = chosenSection === sec;
            return `
              <button
                class="class-pick-btn font-bangers"
                data-section-id="${sec}"
                style="
                  background: ${isSelected ? color : 'var(--white)'};
                  color: ${isSelected ? 'white' : 'var(--ink)'};
                  border: ${isSelected ? '4px' : '3px'} solid var(--ink);
                  padding: 10px 6px;
                  cursor: pointer;
                  font-size: 0.88rem;
                  letter-spacing: 0.04em;
                  box-shadow: ${isSelected ? '4px 4px 0 var(--ink)' : '2px 2px 0 var(--ink)'};
                  transform: ${isSelected ? 'translate(-2px,-2px)' : 'none'};
                  transition: all 0.15s;
                  text-align: center;
                  word-break: break-word;
                "
              >
                ${sec}
                ${isSelected ? '<br><span style="font-size:0.6rem;letter-spacing:0.1em">✓ SELECTED</span>' : ''}
              </button>
            `;
          }).join('')}
        </div>
        ${chosenSection ? `
          <div class="caption-box blue mt-3" style="font-size:0.72rem;text-align:center;width:100%">
            ✅ SELECTED: ${chosenSection}
          </div>
        ` : `
          <div class="font-comic mt-3" style="font-size:0.78rem;color:var(--red);font-weight:700;text-align:center">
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
    return `<div class="font-comic mt-3" style="font-size:0.8rem;text-align:center;color:var(--ink-mid)">Upload a timetable and pick your section first!</div>`;
  }

  const subjects = detectSubjectsForSection(_parsedTimetable, chosenSection);
  if (!subjects.length) {
    return `<div class="font-comic mt-3" style="font-size:0.8rem;text-align:center;color:var(--ink-mid)">No subjects found. Tap Next to continue.</div>`;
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
    <div style="margin-top:10px;">
      <div class="font-comic" style="font-size:0.74rem;color:var(--ink-mid);margin-bottom:10px;line-height:1.4;">
        Toggle OFF subjects you don't attend. For <strong>elective slots</strong> — pick the ONE you're enrolled in, or tap <strong>NONE</strong> if you attend neither.
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${subjects.map(s => {

          /* ── Regular toggle subject ── */
          if (!s.type || s.type === 'subject') {
            const isOn = _chosenSubjects.includes(s.subject);
            let tag = '';
            if (s.isMinor)    tag = `<span style="background:var(--red);color:white;font-size:0.52rem;padding:1px 5px;border:1px solid var(--ink);margin-left:5px;letter-spacing:0.08em">MINOR</span>`;
            else if (s.isOE)  tag = `<span style="background:var(--yellow);color:var(--ink);font-size:0.52rem;padding:1px 5px;border:1px solid var(--ink);margin-left:5px;letter-spacing:0.08em">OE</span>`;
            else if (s.isMDC) tag = `<span style="background:var(--yellow);color:var(--ink);font-size:0.52rem;padding:1px 5px;border:1px solid var(--ink);margin-left:5px;letter-spacing:0.08em">MDC</span>`;
            return `
              <div class="subject-toggle"
                   data-subj="${s.subject.replace(/"/g, '&quot;')}"
                   style="
                     display:flex;align-items:center;gap:10px;
                     padding:10px 12px;
                     border:3px solid var(--ink);
                     background:${isOn ? 'var(--blue)' : 'var(--white)'};
                     cursor:pointer;
                     box-shadow:3px 3px 0 var(--ink);
                     transition:background 0.12s;
                     user-select:none;
                   ">
                <span style="font-size:1.25rem;flex-shrink:0">${isOn ? '\u2705' : '\u2B1C'}</span>
                <div style="flex:1;min-width:0;">
                  <div class="font-bangers" style="font-size:0.92rem;letter-spacing:0.04em;color:${isOn ? 'white' : 'var(--ink)'}">
                    ${s.subject}${tag}
                  </div>
                  ${s.rawCell && s.rawCell !== s.subject ? `
                    <div class="font-comic" style="font-size:0.65rem;color:${isOn ? 'rgba(255,255,255,0.75)' : 'var(--ink-mid)'};margin-top:2px;word-break:break-word;overflow-wrap:anywhere">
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
              <div style="border:3px solid var(--ink);box-shadow:3px 3px 0 var(--ink);padding:10px 12px;background:var(--paper);">
                <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">
                  <span style="font-size:0.65rem;background:var(--ink);color:var(--yellow);padding:2px 7px;font-family:Bangers,cursive;letter-spacing:0.1em">ELECTIVE SLOT</span>
                  <span class="font-comic" style="font-size:0.68rem;color:var(--ink-mid)">— pick ONE or NONE:</span>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;">
                  ${s.choices.map(c => {
                    const picked = c === currentPick;
                    return `
                      <button class="choice-btn"
                              data-group-choices="${encodedChoices}"
                              data-choice="${c.replace(/"/g,'&quot;')}"
                              style="
                                padding:7px 12px;
                                border:2px solid var(--ink);
                                background:${picked ? 'var(--red)' : 'var(--white)'};
                                color:${picked ? 'white' : 'var(--ink)'};
                                font-family:Bangers,cursive;
                                font-size:0.88rem;
                                letter-spacing:0.05em;
                                cursor:pointer;
                                box-shadow:${picked ? '3px 3px 0 var(--ink)' : '1px 1px 0 var(--ink)'};
                                transition:all 0.1s;
                              ">${c}</button>
                    `;
                  }).join('')}
                  <button class="choice-btn"
                          data-group-choices="${encodedChoices}"
                          data-choice="__none__"
                          style="
                            padding:7px 12px;
                            border:2px solid var(--ink);
                            background:${noneActive ? 'var(--ink)' : 'var(--white)'};
                            color:${noneActive ? 'var(--yellow)' : 'var(--ink)'};
                            font-family:Bangers,cursive;
                            font-size:0.88rem;
                            letter-spacing:0.05em;
                            cursor:pointer;
                            box-shadow:${noneActive ? '3px 3px 0 var(--ink)' : '1px 1px 0 var(--ink)'};
                            transition:all 0.1s;
                          ">NONE</button>
                </div>
                <div class="font-comic" style="font-size:0.6rem;color:var(--ink-mid);margin-top:6px;word-break:break-word">${s.rawCell}</div>
              </div>
            `;
          }

          return '';
        }).join('')}
      </div>
      <div class="caption-box blue mt-3" style="font-size:0.7rem;text-align:center;">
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
    <div class="screen active" id="onboarding-screen"
         style="background:${step.bgGradient};position:relative;overflow:hidden;flex-direction:column;">

      <!-- Action lines -->
      <div class="action-lines"></div>

      <!-- Caption top-left -->
      <div style="position:absolute;top:14px;left:14px;z-index:20;">
        <div class="caption-box ${step.captionColor}" style="font-size:0.7rem;letter-spacing:0.1em">${step.caption}</div>
      </div>

      <!-- Page number top-right -->
      <div style="position:absolute;top:14px;right:14px;z-index:20;">
        <div class="page-number">PG ${stepIndex + 1} / ${STEPS.length}</div>
      </div>

      <!-- Action word burst -->
      <div style="position:absolute;top:60px;right:16px;z-index:15;transform:rotate(8deg)">
        <span class="action-burst ${step.actionClass}" style="font-size:2.8rem">${step.actionWord}</span>
      </div>

      <!-- Sprite panel -->
      <div id="sprite-zone" class="sprite-wrap"
           style="flex:1;min-height:${(step.isClassStep || step.isSubjectStep) ? '20vh' : '42vh'};position:relative;z-index:5;">
      </div>

      <!-- Content panel (scrollable on class step) -->
      <div style="
        background:var(--paper);
        border-top:var(--border-thick);
        padding:16px 16px 0;
        position:relative;
        z-index:10;
        ${(step.isClassStep || step.isSubjectStep) ? 'max-height:72vh;overflow-y:auto;' : ''}
      ">

        <!-- Speech bubble -->
        <div class="speech-bubble top" style="margin-bottom:12px;max-width:100%">
          <span class="font-comic bubble-text-target"></span>
        </div>

        <!-- Install instructions -->
        ${step.isInstallStep ? renderInstallPanel() : ''}

        <!-- Timetable upload + section picker -->
        ${step.isClassStep ? renderTimetableUploadPanel() : ''}

        <!-- Subject selection -->
        ${step.isSubjectStep ? renderSubjectPickerPanel() : ''}

        <!-- Step progress dots -->
        <div class="step-dots mt-3">
          ${STEPS.map((_, i) => `
            <div class="step-dot ${i < stepIndex ? 'done' : i === stepIndex ? 'active' : ''}"></div>
          `).join('')}
        </div>

        <!-- Navigation buttons -->
        <div style="padding:16px 0;display:flex;gap:10px;">
          ${stepIndex > 0 ? `<button class="btn-comic small" id="ob-back">← BACK</button>` : ''}
          <button class="btn-comic ${isLast ? 'red' : ''}" id="ob-next"
                  style="flex:1${nextDisabled ? ';opacity:0.5;cursor:not-allowed' : ''}"
                  ${nextDisabled ? 'disabled' : ''}>
            ${step.nextLabel}
          </button>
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
  localStorage.setItem('pwa_onboarded', 'true');
  localStorage.setItem('hasCompletedOnboarding', 'true');
  if (_chosenSubjects) localStorage.setItem('chosen_subjects', JSON.stringify(_chosenSubjects));
  if (typeof onComplete === 'function') onComplete({ selectedSection: chosenSection });
}

/* Export chosen section so app.js can read it */
export function getChosenSection() { return chosenSection; }

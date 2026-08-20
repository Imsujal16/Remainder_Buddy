/**
 * Sound Manager for Spider-Sense (THWIP!)
 *
 * playStepVoiceover(stepIndex, onReady, onAudioActuallyPlayed):
 *
 *   • If audio starts immediately (gesture already happened):
 *       onReady(durationSeconds) fires — caller syncs typewriter to audio length.
 *
 *   • If autoplay is BLOCKED (step 0 / no prior gesture):
 *       onReady is NOT called yet.
 *       A fresh capture-phase listener is registered (NOT a one-time upfront listener,
 *       which would race with the 1000ms loading delay and get consumed early).
 *       When the user taps: audio plays → onReady(duration) fires → typewriter starts.
 *       Audio and text are guaranteed to start at exactly the same moment.
 *
 *   • 12-second safety fallback: if user never interacts, onReady(null) fires
 *       and typewriter runs at default speed.
 */

const NAVIGATION_AUDIO_PATH = './sound assets/navigation.mp3';

const STEP_VOICEOVER_PATHS = [
  './sound assets/step1.wav', // Step 0 — Welcome
  './sound assets/step2.wav', // Step 1 — How it works
  './sound assets/step3.wav', // Step 2 — Load Timetable
  './sound assets/step4.wav', // Step 3 — My Subjects
  './sound assets/step5.wav', // Step 4 — Install
  './sound assets/step6.wav', // Step 5 — Notifications
];

let navigationAudio = null;
let voiceoverAudio = null;

// Pending state when autoplay is blocked
let pendingVoiceover = null; // { path, onReady, onAudioActuallyPlayed, fallbackTimer }
let gestureRetryHandler = null; // current registered gesture listener

function initAudioElements() {
  if (!navigationAudio) {
    navigationAudio = new Audio(NAVIGATION_AUDIO_PATH);
    navigationAudio.volume = 0.6;
    navigationAudio.preload = 'auto';
  }
  if (!voiceoverAudio) {
    voiceoverAudio = new Audio();
    voiceoverAudio.volume = 0.9;
  }
}

initAudioElements();

/**
 * Register a fresh capture-phase gesture listener to retry blocked audio.
 * Called only when play() actually fails — NOT upfront — so there's no
 * race with the loading-screen delay that could consume the listener early.
 */
function registerGestureRetry() {
  // Remove any stale handler first
  if (gestureRetryHandler) {
    window.removeEventListener('click',       gestureRetryHandler, true);
    window.removeEventListener('touchstart',  gestureRetryHandler, true);
    window.removeEventListener('pointerdown', gestureRetryHandler, true);
    gestureRetryHandler = null;
  }

  gestureRetryHandler = () => {
    // Remove all immediately — JS is single-threaded so subsequent events skip this
    window.removeEventListener('click',       gestureRetryHandler, true);
    window.removeEventListener('touchstart',  gestureRetryHandler, true);
    window.removeEventListener('pointerdown', gestureRetryHandler, true);
    gestureRetryHandler = null;

    // Unlock navigation audio silently by playing the base element once
    if (navigationAudio) {
      navigationAudio.play().then(() => {
        navigationAudio.pause();
        navigationAudio.currentTime = 0;
      }).catch(() => {});
    }

    if (!pendingVoiceover) return;

    const { path, onReady, onAudioActuallyPlayed, fallbackTimer } = pendingVoiceover;
    pendingVoiceover = null;
    if (fallbackTimer) clearTimeout(fallbackTimer);

    if (!voiceoverAudio) return;

    // Check that we're still on the same step (src hasn't changed by navigation)
    const filename = path.split('/').pop();
    if (!voiceoverAudio.src.includes(filename)) return;

    voiceoverAudio.currentTime = 0;
    voiceoverAudio.play()
      .then(() => {
        const dur = voiceoverAudio.duration;
        if (onReady) onReady(isFinite(dur) && dur > 0 ? dur : null);
        if (onAudioActuallyPlayed) onAudioActuallyPlayed();
      })
      .catch(() => {
        // Still blocked (rare edge case) — fall through to show text
        if (onReady) onReady(null);
      });
  };

  window.addEventListener('click',       gestureRetryHandler, { passive: true, capture: true });
  window.addEventListener('touchstart',  gestureRetryHandler, { passive: true, capture: true });
  window.addEventListener('pointerdown', gestureRetryHandler, { passive: true, capture: true });
}

/**
 * Play voiceover for a specific onboarding step.
 *
 * @param {number}        stepIndex             - 0-based step index
 * @param {function|null} onReady               - called with audioDuration (s) or null
 * @param {function|null} onAudioActuallyPlayed  - called if deferred audio later plays
 */
export function playStepVoiceover(stepIndex, onReady, onAudioActuallyPlayed) {
  const fireNull = () => { if (onReady) onReady(null); };

  if (stepIndex < 0 || stepIndex >= STEP_VOICEOVER_PATHS.length) return fireNull();
  const path = STEP_VOICEOVER_PATHS[stepIndex];
  if (!path) return fireNull();

  initAudioElements();

  // Cancel any pending retry from a previous step
  if (pendingVoiceover) {
    clearTimeout(pendingVoiceover.fallbackTimer);
    pendingVoiceover = null;
  }
  if (gestureRetryHandler) {
    window.removeEventListener('click',       gestureRetryHandler, true);
    window.removeEventListener('touchstart',  gestureRetryHandler, true);
    window.removeEventListener('pointerdown', gestureRetryHandler, true);
    gestureRetryHandler = null;
  }

  voiceoverAudio.onloadedmetadata = null;
  voiceoverAudio.onerror = null;
  voiceoverAudio.pause();
  voiceoverAudio.src = path;
  voiceoverAudio.currentTime = 0;

  const attemptPlay = () => {
    const duration = voiceoverAudio.duration;

    voiceoverAudio.play()
      .then(() => {
        // ✅ Audio started immediately — fire callback with real duration
        if (onReady) onReady(isFinite(duration) && duration > 0 ? duration : null);
      })
      .catch((err) => {
        // 🚫 Autoplay blocked — register fresh gesture listener and wait.
        //    onReady is deliberately NOT called here; it fires when the gesture plays the audio.
        console.warn(`[THWIP Sound] Step ${stepIndex} blocked — awaiting user gesture:`, err.message);

        // 12-second safety fallback so the bubble doesn't stay blank forever
        const fallbackTimer = setTimeout(() => {
          if (pendingVoiceover && pendingVoiceover.path === path) {
            pendingVoiceover = null;
            if (onReady) onReady(null);
          }
        }, 12000);

        pendingVoiceover = { path, onReady, onAudioActuallyPlayed, fallbackTimer };
        registerGestureRetry(); // ← registered HERE, not upfront in initSoundManager
      });
  };

  if (voiceoverAudio.readyState >= 1) {
    attemptPlay();
  } else {
    voiceoverAudio.onloadedmetadata = () => {
      voiceoverAudio.onloadedmetadata = null;
      attemptPlay();
    };
    voiceoverAudio.onerror = () => {
      voiceoverAudio.onerror = null;
      fireNull();
    };
    voiceoverAudio.load();
  }
}

/**
 * Stop and reset any playing voiceover.
 */
export function stopStepVoiceover() {
  if (pendingVoiceover) {
    clearTimeout(pendingVoiceover.fallbackTimer);
    pendingVoiceover = null;
  }
  if (gestureRetryHandler) {
    window.removeEventListener('click',       gestureRetryHandler, true);
    window.removeEventListener('touchstart',  gestureRetryHandler, true);
    window.removeEventListener('pointerdown', gestureRetryHandler, true);
    gestureRetryHandler = null;
  }
  if (voiceoverAudio) {
    try { voiceoverAudio.pause(); voiceoverAudio.currentTime = 0; } catch (_) {}
  }
}

/**
 * Returns true when the user has muted navigation sounds in Settings.
 */
export function isNavSoundMuted() {
  return localStorage.getItem('nav_sound_muted') === '1';
}

/**
 * Play the crisp navigation click / transition sound effect.
 * Silently skips if the user has muted navigation sounds.
 */
export function playNavigationSound() {
  if (isNavSoundMuted()) return;
  initAudioElements();
  try {
    const clone = navigationAudio.cloneNode();
    clone.volume = 0.6;
    clone.play().catch(() => {});
  } catch (err) {
    console.warn('[THWIP Sound] Could not play navigation audio:', err);
  }
}

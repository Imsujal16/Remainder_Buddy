/**
 * Sound Manager for Spider-Sense (THWIP!)
 * Handles app-wide navigation sound effects and onboarding step voiceovers.
 *
 * playStepVoiceover(stepIndex, onReady):
 *   - Loads audio metadata, then fires onReady(durationSeconds) once playback starts.
 *   - If autoplay is blocked (no prior gesture), fires onReady(null) immediately so
 *     the typewriter subtitle can start at default speed, then silently replays the
 *     audio on the very first user gesture (first touch/click anywhere on the page).
 *   - Returns true if audio actually started, false if deferred.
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

// Saved when autoplay is blocked so we can retry on first gesture
let pendingVoiceover = null; // { path, onAudioActuallyPlayed }

function initSoundManager() {
  if (!navigationAudio) {
    navigationAudio = new Audio(NAVIGATION_AUDIO_PATH);
    navigationAudio.volume = 0.6;
  }
  if (!voiceoverAudio) {
    voiceoverAudio = new Audio();
    voiceoverAudio.volume = 0.9;
  }

  // One-time gesture handler — unlocks audio AND plays any pending step 0 voiceover
  const onFirstGesture = () => {
    window.removeEventListener('click', onFirstGesture, true);
    window.removeEventListener('touchstart', onFirstGesture, true);
    window.removeEventListener('pointerdown', onFirstGesture, true);

    // Unlock navigation audio silently
    if (navigationAudio) {
      navigationAudio.play().then(() => {
        navigationAudio.pause();
        navigationAudio.currentTime = 0;
      }).catch(() => {});
    }

    // If a voiceover was blocked, retry it now (within gesture context)
    if (pendingVoiceover) {
      const { path, onAudioActuallyPlayed } = pendingVoiceover;
      pendingVoiceover = null;

      // Only replay if the audio element still has this file loaded (user may have
      // already navigated away, in which case the src will have changed)
      const filename = path.split('/').pop(); // e.g. "step1.wav"
      if (voiceoverAudio && voiceoverAudio.src.includes(filename)) {
        voiceoverAudio.currentTime = 0;
        voiceoverAudio.play()
          .then(() => {
            if (onAudioActuallyPlayed) onAudioActuallyPlayed();
          })
          .catch(() => {});
      }
    }
  };

  // Use capture=true so this fires even before button click handlers
  window.addEventListener('click', onFirstGesture, { passive: true, capture: true, once: true });
  window.addEventListener('touchstart', onFirstGesture, { passive: true, capture: true, once: true });
  window.addEventListener('pointerdown', onFirstGesture, { passive: true, capture: true, once: true });
}

initSoundManager();

/**
 * Play voiceover dialogue for a specific onboarding step.
 *
 * @param {number}   stepIndex           - 0-based step index
 * @param {function} onReady             - called with audio duration (seconds) when
 *                                         playback starts, or null if deferred by autoplay
 * @param {function} onAudioActuallyPlayed - (optional) called later if deferred audio
 *                                           eventually plays on gesture retry
 * @returns {Promise<boolean>} resolves true if started immediately, false if deferred
 */
export function playStepVoiceover(stepIndex, onReady, onAudioActuallyPlayed) {
  const noAudio = () => { if (onReady) onReady(null); };

  if (stepIndex < 0 || stepIndex >= STEP_VOICEOVER_PATHS.length) { noAudio(); return; }
  const path = STEP_VOICEOVER_PATHS[stepIndex];
  if (!path) { noAudio(); return; }

  if (!voiceoverAudio) initSoundManager();

  // Clear any stale pending voiceover from a previous step
  pendingVoiceover = null;

  // Clear old event handlers on the element
  voiceoverAudio.onloadedmetadata = null;
  voiceoverAudio.onerror = null;
  voiceoverAudio.pause();
  voiceoverAudio.src = path;
  voiceoverAudio.currentTime = 0;

  const attemptPlay = () => {
    const duration = voiceoverAudio.duration;
    const promise = voiceoverAudio.play();

    if (promise !== undefined) {
      promise
        .then(() => {
          // Audio started — fire callback with real duration for synced typewriter
          if (onReady) onReady(isFinite(duration) && duration > 0 ? duration : null);
        })
        .catch((err) => {
          // Autoplay blocked — typewriter starts at default speed, audio retried on gesture
          console.warn(`[THWIP Sound] Step ${stepIndex} voiceover blocked, will retry on first gesture:`, err.message);
          pendingVoiceover = { path, onAudioActuallyPlayed };
          noAudio(); // let typewriter start immediately at default speed
        });
    } else {
      // Legacy browser (no promise)
      if (onReady) onReady(isFinite(duration) && duration > 0 ? duration : null);
    }
  };

  if (voiceoverAudio.readyState >= 1) {
    attemptPlay(); // metadata already cached
  } else {
    voiceoverAudio.onloadedmetadata = () => {
      voiceoverAudio.onloadedmetadata = null;
      attemptPlay();
    };
    voiceoverAudio.onerror = () => {
      voiceoverAudio.onerror = null;
      noAudio();
    };
    voiceoverAudio.load();
  }
}

/**
 * Stop and reset any playing voiceover.
 */
export function stopStepVoiceover() {
  pendingVoiceover = null;
  if (voiceoverAudio) {
    try {
      voiceoverAudio.pause();
      voiceoverAudio.currentTime = 0;
    } catch (_) {}
  }
}

/**
 * Play crisp navigation click/transition sound effect across the app.
 * Runs concurrently with any voiceover — navigation.mp3 is short enough that
 * both can play simultaneously without perceivable audio clash.
 */
export function playNavigationSound() {
  if (!navigationAudio) initSoundManager();
  try {
    navigationAudio.currentTime = 0;
    const promise = navigationAudio.play();
    if (promise !== undefined) {
      promise.catch(() => {
        try {
          const clone = navigationAudio.cloneNode();
          clone.volume = 0.6;
          clone.play().catch(() => {});
        } catch (_) {}
      });
    }
  } catch (err) {
    console.warn('[THWIP Sound] Could not play navigation audio:', err);
  }
}

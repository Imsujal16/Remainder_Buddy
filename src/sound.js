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
 *       A capture-phase listener waits for the very first user gesture.
 *       When it fires: audio plays → onReady(duration) fires → typewriter starts.
 *       This guarantees text and voice start at exactly the same moment.
 *
 *   • 12-second safety fallback: if user never interacts,
 *       onReady(null) fires and typewriter runs at default speed.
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

// Saved when autoplay is blocked so gesture retry can complete the play + callback
let pendingVoiceover = null; // { path, onReady, onAudioActuallyPlayed, fallbackTimer }

function initSoundManager() {
  if (!navigationAudio) {
    navigationAudio = new Audio(NAVIGATION_AUDIO_PATH);
    navigationAudio.volume = 0.6;
  }
  if (!voiceoverAudio) {
    voiceoverAudio = new Audio();
    voiceoverAudio.volume = 0.9;
  }

  /**
   * Fires on the very first user gesture (tap / click / key).
   * Uses capture phase so it runs BEFORE any button click handlers,
   * ensuring audio.play() is called within the gesture context.
   * All three event types are removed on the first call so it only fires once.
   */
  const onFirstGesture = () => {
    // Remove all gesture listeners immediately (manual once-only, handles simultaneous events)
    window.removeEventListener('click',      onFirstGesture, true);
    window.removeEventListener('touchstart', onFirstGesture, true);
    window.removeEventListener('pointerdown',onFirstGesture, true);

    // Unlock navigation audio silently
    if (navigationAudio) {
      navigationAudio.play().then(() => {
        navigationAudio.pause();
        navigationAudio.currentTime = 0;
      }).catch(() => {});
    }

    // Retry any pending blocked voiceover
    if (pendingVoiceover) {
      const { path, onReady, onAudioActuallyPlayed, fallbackTimer } = pendingVoiceover;
      pendingVoiceover = null;
      if (fallbackTimer) clearTimeout(fallbackTimer);

      if (!voiceoverAudio) return;

      // Only replay if the audio element still has this file loaded.
      // If the user somehow navigated to step 1 before tapping, src will differ
      // and we skip — the step 1 audio is already playing correctly.
      const filename = path.split('/').pop(); // e.g. "step1.wav"
      if (!voiceoverAudio.src.includes(filename)) return;

      voiceoverAudio.currentTime = 0;
      voiceoverAudio.play()
        .then(() => {
          const dur = voiceoverAudio.duration;
          if (onReady) onReady(isFinite(dur) && dur > 0 ? dur : null);
          if (onAudioActuallyPlayed) onAudioActuallyPlayed();
        })
        .catch(() => {
          // Still blocked (rare) — fire null so typewriter starts as fallback
          if (onReady) onReady(null);
        });
    }
  };

  window.addEventListener('click',       onFirstGesture, { passive: true, capture: true });
  window.addEventListener('touchstart',  onFirstGesture, { passive: true, capture: true });
  window.addEventListener('pointerdown', onFirstGesture, { passive: true, capture: true });
}

initSoundManager();

/**
 * Play voiceover for a specific onboarding step.
 *
 * @param {number}        stepIndex            - 0-based step index
 * @param {function|null} onReady              - called with audioDuration (s) or null
 * @param {function|null} onAudioActuallyPlayed- called if audio was deferred and later played
 */
export function playStepVoiceover(stepIndex, onReady, onAudioActuallyPlayed) {
  const fireNull = () => { if (onReady) onReady(null); };

  if (stepIndex < 0 || stepIndex >= STEP_VOICEOVER_PATHS.length) return fireNull();
  const path = STEP_VOICEOVER_PATHS[stepIndex];
  if (!path) return fireNull();

  if (!voiceoverAudio) initSoundManager();

  // Cancel any pending retry from a previous step
  if (pendingVoiceover) {
    clearTimeout(pendingVoiceover.fallbackTimer);
    pendingVoiceover = null;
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
        // 🚫 Autoplay blocked (no prior gesture, e.g. step 0 on first load).
        //    Do NOT call onReady yet — wait for the user's first gesture so that
        //    audio and typewriter start at exactly the same moment.
        console.warn(`[THWIP Sound] Step ${stepIndex} blocked — waiting for first gesture:`, err.message);

        // 12-second safety fallback: if user never interacts, show text anyway
        const fallbackTimer = setTimeout(() => {
          if (pendingVoiceover && pendingVoiceover.path === path) {
            pendingVoiceover = null;
            if (onReady) onReady(null);
          }
        }, 12000);

        pendingVoiceover = { path, onReady, onAudioActuallyPlayed, fallbackTimer };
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
  if (voiceoverAudio) {
    try { voiceoverAudio.pause(); voiceoverAudio.currentTime = 0; } catch (_) {}
  }
}

/**
 * Play the crisp navigation click / transition sound effect across the app.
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

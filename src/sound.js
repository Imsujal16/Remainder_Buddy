/**
 * Sound Manager for Spider-Sense (THWIP!)
 * Handles app-wide navigation sound effects and onboarding step voiceovers.
 *
 * Priority rules:
 *   - Navigation sound plays immediately, cutting through any concurrent audio.
 *   - Step voiceovers pause briefly when nav sound fires, then resume from pause.
 *   - Only ONE step voiceover plays at a time — switching steps stops the previous one.
 */

const NAVIGATION_AUDIO_PATH = encodeURI('./sound assets/navigation.mp3');

// step1.wav → step index 0, step2.wav → step index 1, etc.
const STEP_VOICEOVER_PATHS = [
  encodeURI('./sound assets/step1.wav'), // Step 0 — Welcome
  encodeURI('./sound assets/step2.wav'), // Step 1 — How it works
  encodeURI('./sound assets/step3.wav'), // Step 2 — Load Timetable
  encodeURI('./sound assets/step4.wav'), // Step 3 — My Subjects
  encodeURI('./sound assets/step5.wav'), // Step 4 — Install
  encodeURI('./sound assets/step6.wav'), // Step 5 — Notifications
];

let navigationAudio = null;
let stepAudio = null;          // current active step voiceover element
let isUnlocked = false;
let navSoundTimeout = null;    // used to resume voiceover after nav sound ends

/**
 * Initialize navigation audio element and setup browser autoplay unlock handler
 */
function initSoundManager() {
  if (!navigationAudio) {
    navigationAudio = new Audio(NAVIGATION_AUDIO_PATH);
    navigationAudio.volume = 0.6;
  }

  // Unlock browser audio context on first user gesture
  const unlockAudio = () => {
    if (isUnlocked) return;
    isUnlocked = true;

    if (navigationAudio) {
      navigationAudio.play().then(() => {
        navigationAudio.pause();
        navigationAudio.currentTime = 0;
      }).catch(() => {});
    }

    window.removeEventListener('click', unlockAudio);
    window.removeEventListener('touchstart', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
    window.removeEventListener('pointerdown', unlockAudio);
  };

  window.addEventListener('click', unlockAudio, { passive: true });
  window.addEventListener('touchstart', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
}

// Auto init on import
initSoundManager();

/**
 * Play the voiceover for a specific onboarding step.
 * Stops any previously playing voiceover before starting the new one.
 * @param {number} stepIndex - 0-based step index
 */
export function playStepVoiceover(stepIndex) {
  // Stop any currently playing step audio first
  stopStepVoiceover();

  const path = STEP_VOICEOVER_PATHS[stepIndex];
  if (!path) return; // No voiceover for this step

  stepAudio = new Audio(path);
  stepAudio.volume = 0.85;

  const promise = stepAudio.play();
  if (promise !== undefined) {
    promise.catch((err) => {
      // Autoplay blocked — will be triggered on next user gesture
      console.warn('[THWIP Sound] Step voiceover deferred:', err.message);
    });
  }
}

/**
 * Stop and clear any currently playing step voiceover.
 */
export function stopStepVoiceover() {
  if (navSoundTimeout) {
    clearTimeout(navSoundTimeout);
    navSoundTimeout = null;
  }
  if (stepAudio) {
    try {
      stepAudio.pause();
      stepAudio.currentTime = 0;
    } catch (_) {}
    stepAudio = null;
  }
}

/**
 * Play crisp navigation click/transition sound.
 * Briefly ducks the step voiceover, then lets it resume after the nav sound finishes.
 */
export function playNavigationSound() {
  if (!navigationAudio) initSoundManager();

  // Pause voiceover temporarily while nav sound plays
  const wasPlayingVoiceover = stepAudio && !stepAudio.paused;
  const voiceoverTime = wasPlayingVoiceover ? stepAudio.currentTime : null;
  if (wasPlayingVoiceover) {
    try { stepAudio.pause(); } catch (_) {}
  }

  if (navSoundTimeout) {
    clearTimeout(navSoundTimeout);
    navSoundTimeout = null;
  }

  try {
    navigationAudio.currentTime = 0;
    const promise = navigationAudio.play();
    if (promise !== undefined) {
      promise.then(() => {
        // Resume voiceover after nav sound ends (navigation.mp3 is ~0.6s)
        navSoundTimeout = setTimeout(() => {
          if (wasPlayingVoiceover && stepAudio && stepAudio.paused) {
            stepAudio.currentTime = voiceoverTime;
            stepAudio.play().catch(() => {});
          }
          navSoundTimeout = null;
        }, 700); // slight buffer beyond nav sound duration
      }).catch((err) => {
        // Fallback: clone node for rapid taps
        try {
          const clone = navigationAudio.cloneNode();
          clone.volume = 0.6;
          clone.play().catch(() => {});
        } catch (_) {}

        // Still try to resume voiceover
        if (wasPlayingVoiceover && stepAudio && stepAudio.paused) {
          navSoundTimeout = setTimeout(() => {
            stepAudio.currentTime = voiceoverTime;
            stepAudio.play().catch(() => {});
            navSoundTimeout = null;
          }, 700);
        }
      });
    }
  } catch (err) {
    console.warn('[THWIP Sound] Could not play navigation audio:', err);
  }
}

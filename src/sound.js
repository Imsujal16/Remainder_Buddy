/**
 * Sound Manager for Spider-Sense (THWIP!)
 * Handles app-wide navigation sound effects and onboarding step voiceovers.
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
let currentVoiceoverStep = null;
let pendingVoiceoverStep = null;
let isUnlocked = false;

/**
 * Initialize audio elements and setup browser autoplay unlock handler
 */
function initSoundManager() {
  if (!navigationAudio) {
    navigationAudio = new Audio(NAVIGATION_AUDIO_PATH);
    navigationAudio.volume = 0.6;
  }

  if (!voiceoverAudio) {
    voiceoverAudio = new Audio();
    voiceoverAudio.volume = 0.9;
  }

  // Unlock browser audio context on user interaction and play any pending voiceover
  const unlockAudio = () => {
    isUnlocked = true;

    // Silent test to unlock navigation audio
    if (navigationAudio && navigationAudio.paused) {
      navigationAudio.play().then(() => {
        navigationAudio.pause();
        navigationAudio.currentTime = 0;
      }).catch(() => {});
    }

    // Play pending or current step voiceover if paused
    if (pendingVoiceoverStep !== null) {
      const stepToPlay = pendingVoiceoverStep;
      pendingVoiceoverStep = null;
      playStepVoiceover(stepToPlay);
    } else if (currentVoiceoverStep !== null && voiceoverAudio && voiceoverAudio.paused) {
      voiceoverAudio.play().catch(() => {});
    }
  };

  window.addEventListener('click', unlockAudio, { passive: true });
  window.addEventListener('touchstart', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio, { passive: true });
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
}

// Auto init on import
initSoundManager();

/**
 * Play voiceover dialogue for a specific onboarding step (0 to 5)
 * @param {number} stepIndex
 */
export function playStepVoiceover(stepIndex) {
  if (stepIndex < 0 || stepIndex >= STEP_VOICEOVER_PATHS.length) return;
  const path = STEP_VOICEOVER_PATHS[stepIndex];
  if (!path) return;

  if (!voiceoverAudio) initSoundManager();

  currentVoiceoverStep = stepIndex;
  pendingVoiceoverStep = null;

  try {
    voiceoverAudio.pause();
    voiceoverAudio.src = path;
    voiceoverAudio.currentTime = 0;

    const promise = voiceoverAudio.play();
    if (promise !== undefined) {
      promise.catch((err) => {
        console.warn(`[THWIP Sound] Step ${stepIndex} voiceover deferred until user interaction:`, err.message);
        // Save pending step so the first tap/click starts it immediately
        pendingVoiceoverStep = stepIndex;
      });
    }
  } catch (err) {
    console.warn(`[THWIP Sound] Could not play step ${stepIndex} voiceover:`, err);
    pendingVoiceoverStep = stepIndex;
  }
}

/**
 * Stop and reset any playing voiceover dialogue
 */
export function stopStepVoiceover() {
  currentVoiceoverStep = null;
  pendingVoiceoverStep = null;
  if (voiceoverAudio) {
    try {
      voiceoverAudio.pause();
      voiceoverAudio.currentTime = 0;
    } catch (_) {}
  }
}

/**
 * Play crisp navigation click/transition sound effect across the app
 */
export function playNavigationSound() {
  if (!navigationAudio) initSoundManager();

  // If there's a pending voiceover that was deferred by autoplay, try starting it on this click
  if (pendingVoiceoverStep !== null) {
    const stepToPlay = pendingVoiceoverStep;
    pendingVoiceoverStep = null;
    playStepVoiceover(stepToPlay);
  }

  try {
    navigationAudio.currentTime = 0;
    const promise = navigationAudio.play();
    if (promise !== undefined) {
      promise.catch(() => {
        // Fallback: Clone audio node if primary element is busy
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

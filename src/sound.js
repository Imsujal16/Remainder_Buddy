/**
 * Sound Manager for Spider-Sense (THWIP!)
 * Handles app-wide navigation sound effects and onboarding step voiceovers.
 *
 * playStepVoiceover(stepIndex, onReady) fires onReady(durationSeconds) once audio
 * starts playing so callers can sync subtitle typewriter speed to the audio length.
 * onReady(null) is called when autoplay is blocked, letting subtitles fall back to
 * their default speed.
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

function initSoundManager() {
  if (!navigationAudio) {
    navigationAudio = new Audio(NAVIGATION_AUDIO_PATH);
    navigationAudio.volume = 0.6;
  }

  if (!voiceoverAudio) {
    voiceoverAudio = new Audio();
    voiceoverAudio.volume = 0.9;
  }
}

initSoundManager();

/**
 * Play voiceover dialogue for a specific onboarding step.
 * Calls onReady(durationSeconds) once audio starts, or onReady(null) if blocked.
 *
 * @param {number} stepIndex - 0-based step index
 * @param {function|null} onReady - called with audio duration (seconds) or null
 */
export function playStepVoiceover(stepIndex, onReady) {
  const noAudio = () => { if (onReady) onReady(null); };

  if (stepIndex < 0 || stepIndex >= STEP_VOICEOVER_PATHS.length) return noAudio();
  const path = STEP_VOICEOVER_PATHS[stepIndex];
  if (!path) return noAudio();

  if (!voiceoverAudio) initSoundManager();

  currentVoiceoverStep = stepIndex;

  // Clear old handlers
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
          if (onReady) onReady(isFinite(duration) && duration > 0 ? duration : null);
        })
        .catch((err) => {
          // Autoplay blocked — subtitles fall back to default speed.
          // Audio will play once the user taps any button (next gesture unlocks it).
          console.warn(`[THWIP Sound] Step ${stepIndex} voiceover deferred:`, err.message);
          noAudio();
        });
    } else {
      // Older browser: promise-less play
      if (onReady) onReady(isFinite(duration) && duration > 0 ? duration : null);
    }
  };

  if (voiceoverAudio.readyState >= 1) {
    // Metadata already cached from a previous load
    attemptPlay();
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
  currentVoiceoverStep = null;
  if (voiceoverAudio) {
    try {
      voiceoverAudio.pause();
      voiceoverAudio.currentTime = 0;
    } catch (_) {}
  }
}

/**
 * Play crisp navigation click/transition sound effect across the app.
 * Does NOT interrupt the voiceover — navigation.mp3 is short enough (~0.4 s)
 * that both can run simultaneously without perceivable overlap.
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

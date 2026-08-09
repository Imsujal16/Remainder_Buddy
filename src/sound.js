/**
 * Sound Manager for Spider-Sense (THWIP!)
 * Handles onboarding audio playback and app-wide navigation sound effects.
 */

const ONBOARDING_AUDIO_PATH = './sound assets/onboarding screen.mp3';
const NAVIGATION_AUDIO_PATH = './sound assets/navigation.mp3';

let onboardingAudio = null;
let navigationAudio = null;
let isUnlocked = false;

/**
 * Initialize audio elements and setup browser autoplay unlock handler
 */
function initSoundManager() {
  if (!onboardingAudio) {
    onboardingAudio = new Audio(ONBOARDING_AUDIO_PATH);
    onboardingAudio.loop = true;
    onboardingAudio.volume = 0.5;
  }

  if (!navigationAudio) {
    navigationAudio = new Audio(NAVIGATION_AUDIO_PATH);
    navigationAudio.volume = 0.6;
  }

  // Unlock browser audio context on first user interaction
  const unlockAudio = () => {
    if (isUnlocked) return;
    isUnlocked = true;

    // Silent play/pause attempt to unlock audio context in browsers
    navigationAudio.play().then(() => {
      navigationAudio.pause();
      navigationAudio.currentTime = 0;
    }).catch(() => {});

    window.removeEventListener('click', unlockAudio);
    window.removeEventListener('touchstart', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
  };

  window.addEventListener('click', unlockAudio, { passive: true, once: true });
  window.addEventListener('touchstart', unlockAudio, { passive: true, once: true });
  window.addEventListener('keydown', unlockAudio, { passive: true, once: true });
}

// Auto init on import
initSoundManager();

/**
 * Play onboarding background theme sound
 */
export function playOnboardingSound() {
  if (!onboardingAudio) initSoundManager();
  try {
    onboardingAudio.currentTime = 0;
    const promise = onboardingAudio.play();
    if (promise !== undefined) {
      promise.catch((err) => {
        console.warn('[THWIP Sound] Onboarding audio play deferred until user interaction:', err);
      });
    }
  } catch (err) {
    console.warn('[THWIP Sound] Could not play onboarding audio:', err);
  }
}

/**
 * Stop onboarding sound when leaving onboarding screen
 */
export function stopOnboardingSound() {
  if (onboardingAudio) {
    try {
      onboardingAudio.pause();
      onboardingAudio.currentTime = 0;
    } catch (_) {}
  }
}

/**
 * Play crisp navigation click/transition sound effect across the app
 */
export function playNavigationSound() {
  if (!navigationAudio) initSoundManager();
  try {
    // Reset position so fast consecutive taps re-trigger immediately
    navigationAudio.currentTime = 0;
    const promise = navigationAudio.play();
    if (promise !== undefined) {
      promise.catch((err) => {
        // Fallback: Clone audio node if primary element is locked or busy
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

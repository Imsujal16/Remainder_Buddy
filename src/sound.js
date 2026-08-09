/**
 * Sound Manager for Spider-Sense (THWIP!)
 * Handles onboarding audio playback and app-wide navigation sound effects.
 */

const ONBOARDING_AUDIO_PATH = encodeURI('./sound assets/onboarding screen.mp3');
const NAVIGATION_AUDIO_PATH = encodeURI('./sound assets/navigation.mp3');

let onboardingAudio = null;
let navigationAudio = null;
let isOnboardingActive = false;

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

  // Unlock browser audio context and start onboarding sound if pending
  const unlockAudio = () => {
    if (navigationAudio) {
      navigationAudio.play().then(() => {
        navigationAudio.pause();
        navigationAudio.currentTime = 0;
      }).catch(() => {});
    }

    if (isOnboardingActive && onboardingAudio && onboardingAudio.paused) {
      onboardingAudio.play().catch((err) => {
        console.warn('[THWIP Sound] Onboarding retry on gesture failed:', err);
      });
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
 * Play onboarding background theme sound
 */
export function playOnboardingSound() {
  if (!onboardingAudio) initSoundManager();
  isOnboardingActive = true;

  try {
    if (onboardingAudio.paused) {
      const promise = onboardingAudio.play();
      if (promise !== undefined) {
        promise.catch((err) => {
          console.warn('[THWIP Sound] Onboarding audio play deferred until user gesture:', err.message);
        });
      }
    }
  } catch (err) {
    console.warn('[THWIP Sound] Could not play onboarding audio:', err);
  }
}

/**
 * Stop onboarding sound when leaving onboarding screen
 */
export function stopOnboardingSound() {
  isOnboardingActive = false;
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

  // If onboarding is active but background audio is paused (e.g. autoplay deferred), trigger it now on user click
  if (isOnboardingActive && onboardingAudio && onboardingAudio.paused) {
    onboardingAudio.play().catch(() => {});
  }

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

/**
 * Sound Manager for Spider-Sense (THWIP!)
 * Handles app-wide navigation sound effects.
 */

const NAVIGATION_AUDIO_PATH = encodeURI('./sound assets/navigation.mp3');

let navigationAudio = null;
let isUnlocked = false;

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

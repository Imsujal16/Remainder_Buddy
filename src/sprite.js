/**
 * SpriteRenderer — maps sprite names to local SVG/PNG paths
 *
 * Original sprites (SVG-first for quality):
 *   upside_down, swing1, swing2, crouch
 *
 * New high-res comic art sprites (PNG-first — crisp background-removed PNGs):
 *   sp_action       — shooting web mid-swing (dynamic!)
 *   sp_thinking     — standing, touching mask (pensive/planning)
 *   sp_leap         — leaping/jumping pose   (excited)
 *   sp_crouch_web   — crouching on web rope  (stealthy/ready)
 *   sp_swing_classic — classic full web swing (hero arrival)
 */

const SPRITES = {
  /* ── Legacy sprites (kept for compat) ── */
  upside_down: {
    svg: './upside_down.svg',
    png: './upside_down.png',
    label: 'Spider-Man hanging upside down',
    defaultAnim: 'animate-float',
    preferSvg: true,
  },
  swing1: {
    svg: './swing 1.svg',
    png: './swing 1.png',
    label: 'Spider-Man swinging on a web',
    defaultAnim: 'animate-swing',
    preferSvg: true,
  },
  swing2: {
    svg: './swing2.svg',
    png: './swing2.png',
    label: 'Spider-Man mid-action swing',
    defaultAnim: 'animate-float',
    preferSvg: true,
  },
  crouch: {
    svg: './crouch.svg',
    png: './crouch.png',
    label: 'Spider-Man crouching tactically',
    defaultAnim: 'animate-bounce',
    preferSvg: true,
  },

  /* ── New high-quality comic art sprites ── */
  sp_action: {
    svg: './sp_action.svg',
    png: './sp_action.png',
    label: 'Spider-Man shooting web in dynamic action pose',
    defaultAnim: 'animate-swing',
    preferSvg: false,   // PNG is cleaner for these
  },
  sp_thinking: {
    svg: './sp_thinking.svg',
    png: './sp_thinking.png',
    label: 'Spider-Man standing, touching mask thoughtfully',
    defaultAnim: 'animate-float',
    preferSvg: false,
  },
  sp_leap: {
    svg: './sp_leap.svg',
    png: './sp_leap.png',
    label: 'Spider-Man leaping into action',
    defaultAnim: 'animate-bounce',
    preferSvg: false,
  },
  sp_crouch_web: {
    svg: './sp_crouch_web.svg',
    png: './sp_crouch_web.png',
    label: 'Spider-Man crouching on web rope',
    defaultAnim: 'animate-float',
    preferSvg: false,
  },
  sp_swing_classic: {
    svg: './sp_swing_classic.svg',
    png: './sp_swing_classic.png',
    label: 'Spider-Man in classic full web swing pose',
    defaultAnim: 'animate-swing',
    preferSvg: false,
  },
};

/**
 * Resolve a sprite name — supports random pools.
 * Pass an array like ['sp_action', 'sp_leap'] to pick randomly each render.
 * Pass a single string for a specific sprite.
 */
function resolveSpriteName(nameOrPool) {
  if (Array.isArray(nameOrPool)) {
    return nameOrPool[Math.floor(Math.random() * nameOrPool.length)];
  }
  return nameOrPool;
}

/**
 * Render a sprite into a container element.
 * @param {HTMLElement} container - Element to render into
 * @param {string|string[]} spriteName - Key from SPRITES, or array to pick randomly
 * @param {Object} opts
 * @param {string} opts.anim - Animation class override
 * @param {string} opts.style - Inline style override
 * @param {boolean} opts.enter - Apply enter animation
 */
function renderSprite(container, spriteName, opts = {}) {
  const name = resolveSpriteName(spriteName);
  const sprite = SPRITES[name];
  if (!sprite) { console.warn('Unknown sprite:', name); return; }

  const anim = opts.anim ?? sprite.defaultAnim;
  const enterCls = opts.enter ? ' animate-enter' : '';

  const img = document.createElement('img');
  img.className = `sprite-img ${anim}${enterCls}`;
  img.alt = sprite.label;
  img.style.cssText = opts.style || '';

  // For new PNG-first sprites, load PNG directly (crisper than embedded SVG)
  if (sprite.preferSvg === false) {
    let usingPng = true;
    img.src = sprite.png;
    img.onerror = () => {
      if (usingPng) {
        usingPng = false;
        img.src = sprite.svg;
      }
    };
  } else {
    // Legacy SVG-first behaviour
    let usingSvg = true;
    img.src = sprite.svg;
    img.onerror = () => {
      if (usingSvg) {
        usingSvg = false;
        img.src = sprite.png;
      }
    };
  }

  container.innerHTML = '';
  container.appendChild(img);

  // Remove animate-enter after 500ms so continuous loop animation (swing/float/bounce) takes over
  if (opts.enter) {
    setTimeout(() => {
      img.classList.remove('animate-enter');
    }, 500);
  }

  return img;
}

/**
 * Change sprite with a quick exit → enter animation.
 */
function transitionSprite(container, spriteName, opts = {}) {
  const existingImg = container.querySelector('.sprite-img');
  if (existingImg) {
    existingImg.style.transition = 'transform 0.12s ease, opacity 0.12s ease';
    existingImg.style.transform = 'translateX(-20px)';
    existingImg.style.opacity = '0';
    setTimeout(() => renderSprite(container, spriteName, { ...opts, enter: true }), 120);
  } else {
    renderSprite(container, spriteName, { ...opts, enter: true });
  }
}

/**
 * Preload all sprite assets into memory cache for instant rendering
 */
function preloadAllSprites() {
  Object.values(SPRITES).forEach(s => {
    if (s.png) { const img1 = new Image(); img1.src = s.png; }
    if (s.svg) { const img2 = new Image(); img2.src = s.svg; }
  });
}

// Automatically trigger background preloading on module load
preloadAllSprites();

const ALL_SPRITES = Object.keys(SPRITES);

export { SPRITES, ALL_SPRITES, renderSprite, transitionSprite, preloadAllSprites };

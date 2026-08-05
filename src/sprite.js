/**
 * SpriteRenderer — maps sprite names to local SVG/PNG paths
 * Falls back to PNG if SVG fails (e.g. browser quirks with large SVGs)
 */

const SPRITES = {
  upside_down: {
    svg: './upside_down.svg',
    png: './upside_down.png',
    label: 'Spider-Man hanging upside down',
    defaultAnim: 'animate-float',
  },
  swing1: {
    svg: './swing 1.svg',
    png: './swing 1.png',
    label: 'Spider-Man swinging on a web',
    defaultAnim: 'animate-swing',
  },
  swing2: {
    svg: './swing2.svg',
    png: './swing2.png',
    label: 'Spider-Man mid-action swing',
    defaultAnim: 'animate-float',
  },
  crouch: {
    svg: './crouch.svg',
    png: './crouch.png',
    label: 'Spider-Man crouching tactically',
    defaultAnim: 'animate-bounce',
  },
};

/**
 * Render a sprite into a container element.
 * @param {HTMLElement} container - Element to render into
 * @param {string} spriteName - Key from SPRITES
 * @param {Object} opts
 * @param {string} opts.anim - Animation class override
 * @param {string} opts.style - Inline style override
 * @param {boolean} opts.enter - Apply enter animation
 */
function renderSprite(container, spriteName, opts = {}) {
  const sprite = SPRITES[spriteName];
  if (!sprite) { console.warn('Unknown sprite:', spriteName); return; }

  const anim = opts.anim ?? sprite.defaultAnim;
  const enterCls = opts.enter ? ' animate-enter' : '';

  // Try SVG first, fallback to PNG on error
  const img = document.createElement('img');
  img.className = `sprite-img ${anim}${enterCls}`;
  img.alt = sprite.label;
  img.style.cssText = opts.style || '';

  let usingSvg = true;
  img.src = sprite.svg;
  img.onerror = () => {
    if (usingSvg) {
      usingSvg = false;
      img.src = sprite.png;
    }
  };

  container.innerHTML = '';
  container.appendChild(img);
  return img;
}

/**
 * Change sprite with a quick exit → enter animation.
 */
function transitionSprite(container, spriteName, opts = {}) {
  const existingImg = container.querySelector('.sprite-img');
  if (existingImg) {
    existingImg.style.transition = 'transform 0.25s ease, opacity 0.25s ease';
    existingImg.style.transform = 'translateX(-40px)';
    existingImg.style.opacity = '0';
    setTimeout(() => renderSprite(container, spriteName, { ...opts, enter: true }), 260);
  } else {
    renderSprite(container, spriteName, { ...opts, enter: true });
  }
}

export { SPRITES, renderSprite, transitionSprite };

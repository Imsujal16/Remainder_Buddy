const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });

  const page = await context.newPage();
  const outDir = path.join(__dirname, 'verify_assets');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  console.log('Navigating to app with reset=1...');
  await page.goto('http://localhost:8080?reset=1', { waitUntil: 'domcontentloaded' });

  // Wait 1.3s for loading screen fade out
  await page.waitForTimeout(1300);
  console.log('Capturing step 0 typewriter typing after loading screen fade...');
  await page.screenshot({ path: path.join(outDir, '01_step0_typewriter_typing.png') });

  // Wait 1.5s more to capture mid-typing
  await page.waitForTimeout(1200);
  const spriteClasses = await page.getAttribute('#sprite-zone img', 'class');
  console.log('Sprite image class list after 2.5s:', spriteClasses);

  await page.screenshot({ path: path.join(outDir, '02_step0_typewriter_swing_active.png') });

  // Go to step 1 (How it works - crouch sprite breathing)
  await page.click('button:has-text("YEAH, LET\'S GO!")');
  await page.waitForTimeout(600);
  const step1SpriteClasses = await page.getAttribute('#sprite-zone img', 'class');
  console.log('Step 1 Sprite image class list:', step1SpriteClasses);

  await page.screenshot({ path: path.join(outDir, '03_step1_crouch_breathing.png') });

  await browser.close();
  console.log('VERIFICATION COMPLETE!');
})();

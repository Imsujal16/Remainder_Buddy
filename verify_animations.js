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
  await page.goto('http://localhost:8080?reset=1', { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  // Capture early typewriter typing
  await page.screenshot({ path: path.join(outDir, '01_typewriter_typing.png') });
  console.log('Captured typewriter mid-typing frame');

  // Wait for typing to complete
  await page.waitForTimeout(1800);
  await page.screenshot({ path: path.join(outDir, '02_typewriter_complete_welcome.png') });

  // Move to step 1 (How it works - crouch sprite breathing)
  await page.click('button:has-text("YEAH, LET\'S GO!")');
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(outDir, '03_crouch_breathing_step.png') });

  await browser.close();
  console.log('VERIFICATION SCREENSHOTS CAPTURED SUCCESSFULLY!');
})();

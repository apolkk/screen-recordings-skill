// Long-lived Chromium session. Start it once per task (in the background); probes and scenarios
// connect to it over CDP, so each one continues from the page's current state instead of
// replaying the whole flow in a fresh browser.
//
//   APP_URL=http://localhost:3000 node browser.js     headless
//   HEADED=1 node browser.js                          visible window
//
// Prints "ready ..." once the page has loaded APP_URL. Stop it with Ctrl-C or SIGTERM.

const os = require('os');
const path = require('path');
const { loadPlaywright, config } = require('./playwright.js');

const { chromium } = loadPlaywright();
const profileDir = process.env.PROFILE_DIR || path.join(os.tmpdir(), 'screen-recordings-profile');

(async () => {
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: process.env.HEADED !== '1',
    viewport: { width: config.width, height: config.height },
    args: [`--remote-debugging-port=${config.cdpPort}`]
  });
  const page = context.pages()[0] || await context.newPage();
  page.on('dialog', dialog => dialog.accept());
  await page.goto(config.appUrl, { waitUntil: 'networkidle' });
  console.log(`ready http://127.0.0.1:${config.cdpPort} (${config.width}x${config.height}, profile ${profileDir})`);

  const shutdown = async () => {
    await context.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  await new Promise(() => {});
})().catch(error => {
  console.error(error);
  process.exit(1);
});

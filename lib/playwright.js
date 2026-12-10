// Finds Playwright: PLAYWRIGHT_PATH if set, otherwise the project's own node_modules (searched
// from the current directory), otherwise a global install.

function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_PATH, 'playwright', '@playwright/test'].filter(Boolean);
  for (const candidate of candidates) {
    try {
      return require(require.resolve(candidate, { paths: [process.cwd(), __dirname] }));
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error('Playwright not found. Run `npm i -D playwright && npx playwright install chromium` in the project, or set PLAYWRIGHT_PATH.');
}

const config = {
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  width: parseInt(process.env.WIDTH, 10) || 1600,
  height: parseInt(process.env.HEIGHT, 10) || 1000,
  cdpPort: process.env.CDP_PORT || '9333'
};

module.exports = { loadPlaywright, config };

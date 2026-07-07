const fs = require('fs');
const path = require('path');
const os = require('os');
const { runWithRetry } = require('./utils');
const logger = require('./logger');

function seleniumAvailable() {
  try {
    require.resolve('selenium-webdriver');
    return true;
  } catch {
    return false;
  }
}

/**
 * Attempts to start a safaridriver session. Returns null instead of
 * throwing when Safari automation isn't usable on this machine (wrong OS,
 * selenium-webdriver missing, or Remote Automation not enabled) -- callers
 * use that to skip Safari for the run rather than crashing it. Always
 * logs a warning explaining why, so the skip isn't silent.
 */
async function tryStartSafariDriver() {
  if (os.platform() !== 'darwin') {
    logger.warn('Skipping safari: only supported on macOS (drives the real Safari.app via safaridriver).');
    return null;
  }
  if (!seleniumAvailable()) {
    logger.warn('Skipping safari: selenium-webdriver is not installed. Run: npm install selenium-webdriver');
    return null;
  }

  const { Builder } = require('selenium-webdriver');
  try {
    return await new Builder().forBrowser('safari').build();
  } catch (err) {
    logger.warn(
      `Skipping safari: failed to start SafariDriver (${err.message}). ` +
      'Make sure "Allow Remote Automation" is enabled in Safari\'s Develop menu, ' +
      'and that you have run `safaridriver --enable` at least once.'
    );
    return null;
  }
}

// SafariDriver has no native full-page screenshot support, so captures are
// always viewport-only regardless of the "fullPage" config setting.
async function captureSafari(driver, { url, viewport, timeoutMs, filePath }) {
  const start = Date.now();
  let attempts = 0;

  try {
    await runWithRetry(
      async (attempt) => {
        attempts = attempt;
        await driver.manage().setTimeouts({ pageLoad: timeoutMs });
        await driver.manage().window().setRect({ width: viewport.width, height: viewport.height });
        await driver.get(url);
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        const base64Png = await driver.takeScreenshot();
        fs.writeFileSync(filePath, base64Png, 'base64');
      },
      { onRetry: (err) => logger.warn(`safari failed on ${url} (${err.message}) -- retrying once...`) }
    );
    return { status: 'success', file: path.basename(filePath), durationMs: Date.now() - start, attempts };
  } catch (err) {
    return { status: 'failed', error: err.message, attempts, durationMs: Date.now() - start };
  }
}

module.exports = { tryStartSafariDriver, captureSafari };

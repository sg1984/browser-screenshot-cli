const fs = require('fs');
const path = require('path');
const { runWithRetry } = require('./utils');
const logger = require('./logger');

async function takeScreenshot(browser, { url, viewport, fullPage, timeoutMs, filePath }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    await page.screenshot({ path: filePath, fullPage });
  } finally {
    await context.close();
  }
}

/**
 * Captures one screenshot, retrying once on any failure (most commonly a
 * navigation timeout). Never throws -- callers get a structured result so
 * one bad URL/browser combo can't take down the whole run.
 */
async function captureWithRetry({ label, browser, url, viewport, fullPage, timeoutMs, filePath }) {
  const start = Date.now();
  let attempts = 0;

  try {
    await runWithRetry(
      async (attempt) => {
        attempts = attempt;
        await takeScreenshot(browser, { url, viewport, fullPage, timeoutMs, filePath });
      },
      {
        onRetry: (err) =>
          logger.warn(`${label} failed on ${url} (${err.message}) -- retrying once...`),
      }
    );
    return {
      status: 'success',
      file: path.basename(filePath),
      durationMs: Date.now() - start,
      attempts,
    };
  } catch (err) {
    return {
      status: 'failed',
      error: err.message,
      attempts,
      durationMs: Date.now() - start,
    };
  }
}

module.exports = { captureWithRetry };

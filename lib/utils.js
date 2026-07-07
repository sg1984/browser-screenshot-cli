function domainFor(url) {
  const { hostname } = new URL(url);
  // Keep folder names filesystem-safe (hostnames are already safe, but
  // ports/userinfo could theoretically sneak in via unusual URLs).
  return hostname.replace(/[^a-zA-Z0-9.-]/g, '_');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs fn() once, and once more if the first attempt throws. The retry
 * gives transient network/timeout errors a second chance before we mark
 * a URL as failed, without retrying indefinitely.
 */
async function runWithRetry(fn, { onRetry } = {}) {
  try {
    return await fn(1);
  } catch (firstErr) {
    if (onRetry) onRetry(firstErr);
    return fn(2);
  }
}

/**
 * Runs worker(item) over items with at most `limit` in flight at once.
 * Each of `limit` runners pulls the next item as soon as it's free, so
 * slower items don't hold up faster ones behind them.
 */
async function runWithConcurrency(items, limit, worker) {
  let cursor = 0;
  async function runner() {
    while (cursor < items.length) {
      const item = items[cursor];
      cursor += 1;
      await worker(item);
    }
  }
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, runner);
  await Promise.all(runners);
}

/**
 * Serializes calls to fn so only one runs at a time, in call order,
 * regardless of how many callers invoke it concurrently. Used to keep
 * Safari captures single-file (safaridriver only supports one session)
 * even while other browsers run fully in parallel across URLs.
 */
function createMutex() {
  let chain = Promise.resolve();
  return function runExclusive(fn) {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  };
}

module.exports = { domainFor, sleep, runWithRetry, runWithConcurrency, createMutex };

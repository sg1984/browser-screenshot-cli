const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const DEFAULTS = {
  browsers: ['chromium', 'firefox', 'webkit'],
  outputDir: 'output',
  fullPage: true,
  viewport: { width: 1920, height: 1080 },
  mobileViewport: { width: 390, height: 844 },
  mobile: false,
  timeoutMs: 30000,
  concurrency: 3,
};

const VALID_BROWSERS = ['chromium', 'firefox', 'webkit', 'safari'];

/**
 * "urls" accepts either a flat array (single ungrouped run, kept for
 * backwards compatibility) or an object mapping group name -> array of
 * URLs. Both are normalized to the same internal shape so the rest of the
 * app never has to branch on which form was used.
 */
function normalizeUrls(urlsInput) {
  if (Array.isArray(urlsInput)) {
    if (urlsInput.length === 0) {
      throw new Error('Config "urls" array must not be empty.');
    }
    return [{ group: null, urls: urlsInput }];
  }

  if (urlsInput && typeof urlsInput === 'object') {
    const entries = Object.entries(urlsInput);
    if (entries.length === 0) {
      throw new Error('Config "urls" object must contain at least one group.');
    }
    return entries.map(([group, urls]) => {
      if (!Array.isArray(urls) || urls.length === 0) {
        throw new Error(`Config group "${group}" must be a non-empty array of URLs.`);
      }
      return { group, urls };
    });
  }

  throw new Error('Config "urls" must be an array of URLs, or an object mapping group names to arrays of URLs.');
}

function loadConfig(configPath) {
  const resolved = path.resolve(configPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Config file not found: ${resolved}`);
  }

  const raw = fs.readFileSync(resolved, 'utf8');
  const ext = path.extname(resolved).toLowerCase();

  let parsed;
  try {
    if (ext === '.yaml' || ext === '.yml') {
      parsed = yaml.load(raw);
    } else {
      parsed = JSON.parse(raw);
    }
  } catch (err) {
    throw new Error(`Failed to parse config file (${ext || 'json'}): ${err.message}`);
  }

  if (!parsed || !parsed.urls) {
    throw new Error('Config must contain a "urls" array or group object.');
  }

  const urlGroups = normalizeUrls(parsed.urls);

  let urlCount = 0;
  for (const { group, urls } of urlGroups) {
    for (const url of urls) {
      try {
        new URL(url);
      } catch {
        throw new Error(`Invalid URL in config${group ? ` (group "${group}")` : ''}: "${url}"`);
      }
      urlCount += 1;
    }
  }

  const merged = {
    ...DEFAULTS,
    ...parsed,
    urlGroups,
    urlCount,
    viewport: { ...DEFAULTS.viewport, ...(parsed.viewport || {}) },
    mobileViewport: { ...DEFAULTS.mobileViewport, ...(parsed.mobileViewport || {}) },
  };
  delete merged.urls;

  if (!Array.isArray(merged.browsers) || merged.browsers.length === 0) {
    throw new Error('Config "browsers" must be a non-empty array.');
  }
  for (const b of merged.browsers) {
    if (!VALID_BROWSERS.includes(b)) {
      throw new Error(`Unknown browser "${b}". Valid options: ${VALID_BROWSERS.join(', ')}`);
    }
  }

  if (!Number.isInteger(merged.concurrency) || merged.concurrency < 1) {
    throw new Error('Config "concurrency" must be a positive integer.');
  }

  return merged;
}

module.exports = { loadConfig, DEFAULTS, VALID_BROWSERS };

const fs = require('fs');
const path = require('path');

const RESULTS_FILENAME = 'results.json';

function resultsPath(outputDir) {
  return path.join(outputDir, RESULTS_FILENAME);
}

/**
 * Loads existing results.json (if present) so separate runs -- e.g. the
 * Playwright capture followed by the standalone Safari script -- merge
 * into one combined report instead of clobbering each other.
 */
function loadResults(outputDir) {
  const file = resultsPath(outputDir);
  if (!fs.existsSync(file)) {
    return { generatedAt: null, sites: {} };
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { generatedAt: null, sites: {} };
  }
}

function saveResults(outputDir, results) {
  fs.mkdirSync(outputDir, { recursive: true });
  results.generatedAt = new Date().toISOString();
  fs.writeFileSync(resultsPath(outputDir), JSON.stringify(results, null, 2));
}

/**
 * Merges a single browser's outcome for a domain into the results tree,
 * creating the domain entry if it doesn't exist yet.
 */
function recordBrowserResult(results, { domain, url, browser, entry, group = null }) {
  if (!results.sites[domain]) {
    results.sites[domain] = { url, group, browsers: {} };
  } else if (group && !results.sites[domain].group) {
    // Fills in the group if an earlier run (e.g. capture-safari.js before
    // this feature existed) created the entry without one.
    results.sites[domain].group = group;
  }
  results.sites[domain].browsers[browser] = entry;
}

module.exports = { loadResults, saveResults, recordBrowserResult, resultsPath };

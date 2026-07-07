const fs = require('fs');

const RUN_PREFIX = 'run-';

/**
 * Filesystem-safe, chronologically-sortable folder name for a run, e.g.
 * "run-2026-07-07T15-42-10Z". Colons are stripped (invalid on some
 * filesystems) but the ISO ordering is preserved, so plain string sort
 * still sorts runs oldest-to-newest.
 */
function timestampSlug(date = new Date()) {
  const iso = date.toISOString().replace(/:/g, '-').replace(/\.\d+Z$/, 'Z');
  return `${RUN_PREFIX}${iso}`;
}

/**
 * Finds the most recently created run folder directly under baseDir, or
 * null if none exist yet. Used so --report-only and capture-safari.js can
 * default to "the run that just happened" without the caller having to
 * name it explicitly.
 */
function latestRunDir(baseDir) {
  if (!fs.existsSync(baseDir)) return null;
  const runs = fs.readdirSync(baseDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith(RUN_PREFIX))
    .map((entry) => entry.name)
    .sort();
  return runs.length > 0 ? runs[runs.length - 1] : null;
}

module.exports = { timestampSlug, latestRunDir };

#!/usr/bin/env node
'use strict';

// Real Safari screenshots via Selenium + Apple's safaridriver.
//
// This is a separate, macOS-only path because Playwright's "webkit" engine
// is NOT Safari -- it's a close relative used for testing, but it doesn't
// share Safari's exact rendering engine, extensions, or ITP behavior.
// safaridriver is Apple's own WebDriver implementation and is the only way
// to automate the real Safari.app. See README.md for setup requirements.
//
// index.js can also capture Safari directly (add "safari" to the config's
// "browsers" list) and will skip it gracefully if it's unavailable. This
// script remains as a standalone way to (re)capture just Safari -- e.g. to
// add it to results captured earlier without re-running the other browsers.

const path = require('path');
const { Command } = require('commander');

const { loadConfig } = require('./lib/config');
const { tryStartSafariDriver, captureSafari } = require('./lib/safariCapture');
const { loadResults, saveResults, recordBrowserResult } = require('./lib/results');
const { generateReport } = require('./lib/report');
const { generatePdf } = require('./lib/pdf');
const { domainFor } = require('./lib/utils');
const { timestampSlug, latestRunDir } = require('./lib/runDir');
const logger = require('./lib/logger');

const program = new Command();
program
  .name('capture-safari')
  .description('Capture real Safari screenshots via Selenium + safaridriver (macOS only).')
  .requiredOption('-c, --config <path>', 'path to JSON or YAML config file', 'urls.json')
  .option('-o, --output <dir>', 'override the output directory from the config')
  .option('--pdf', 'also export report.html to report.pdf (e.g. for attaching to a ticket)')
  .option('-r, --run <name>', 'run folder name (default: the latest existing run, so this merges into it)')
  .parse(process.argv);

const opts = program.opts();

function logEntry(domain, key, entry) {
  if (entry.status === 'success') {
    logger.success(`${domain} [${key}] -> ${entry.file} (${entry.durationMs}ms)`);
  } else {
    logger.error(`${domain} [${key}] -> ${entry.error}`);
  }
}

async function main() {
  const config = loadConfig(opts.config);
  const baseDir = path.resolve(opts.output || config.outputDir);

  // Defaults to the most recently created run folder so this naturally
  // merges Safari into the screenshots index.js just captured, without
  // having to know or pass its timestamp. Falls back to a fresh run
  // folder if none exists yet (e.g. running this script on its own).
  const runName = opts.run || latestRunDir(baseDir) || timestampSlug();
  const outputDir = path.join(baseDir, runName);
  logger.info(`Run output directory: ${outputDir}`);

  logger.info(`Loaded ${config.urlCount} URL(s) from ${opts.config}`);
  logger.warn(
    'Safari capture requires: Safari > Settings > Advanced > "Show Develop menu", ' +
    'then Develop > Allow Remote Automation enabled, and `safaridriver --enable` run once.'
  );

  // Unlike index.js (which skips Safari and keeps going if it's
  // unavailable), this script's only job is Safari -- so treat that as a
  // hard failure rather than silently doing nothing.
  const driver = await tryStartSafariDriver();
  if (!driver) {
    logger.error('Could not start Safari. See the warning above for how to fix it.');
    return 1;
  }

  const results = loadResults(outputDir);

  try {
    for (const { group, urls } of config.urlGroups) {
      for (const url of urls) {
        const domain = domainFor(url);
        logger.info(`Capturing ${url} in Safari${group ? ` [${group}]` : ''}`);

        const entry = await captureSafari(driver, {
          url,
          viewport: config.viewport,
          timeoutMs: config.timeoutMs,
          filePath: path.join(outputDir, domain, 'safari.png'),
        });
        logEntry(domain, 'safari', entry);
        recordBrowserResult(results, { domain, url, browser: 'safari', entry, group });

        if (config.mobile) {
          const mobileEntry = await captureSafari(driver, {
            url,
            viewport: config.mobileViewport,
            timeoutMs: config.timeoutMs,
            filePath: path.join(outputDir, domain, 'safari-mobile.png'),
          });
          logEntry(domain, 'safari-mobile', mobileEntry);
          recordBrowserResult(results, { domain, url, browser: 'safari-mobile', entry: mobileEntry, group });
        }

        saveResults(outputDir, results);
      }
    }
  } finally {
    await driver.quit();
  }

  const reportPath = generateReport(outputDir);
  logger.success(`Report updated at ${reportPath}`);

  if (opts.pdf) {
    const pdfPath = await generatePdf(outputDir);
    logger.success(`PDF exported to ${pdfPath}`);
  }

  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    logger.error(err.stack || err.message);
    process.exit(1);
  });

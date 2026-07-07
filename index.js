#!/usr/bin/env node
'use strict';

const path = require('path');
const { Command } = require('commander');
const { chromium, firefox, webkit } = require('playwright');

const { loadConfig } = require('./lib/config');
const { captureWithRetry } = require('./lib/browserCapture');
const { tryStartSafariDriver, captureSafari } = require('./lib/safariCapture');
const { loadResults, saveResults, recordBrowserResult } = require('./lib/results');
const { generateReport } = require('./lib/report');
const { generatePdf } = require('./lib/pdf');
const { domainFor, runWithConcurrency, createMutex } = require('./lib/utils');
const { timestampSlug, latestRunDir } = require('./lib/runDir');
const logger = require('./lib/logger');

const LAUNCHERS = { chromium, firefox, webkit };

const program = new Command();
program
  .name('browser-screenshot-cli')
  .description('Capture screenshots of a list of URLs across multiple browsers for visual QA.')
  .requiredOption('-c, --config <path>', 'path to JSON or YAML config file', 'urls.json')
  .option('-o, --output <dir>', 'override the output directory from the config')
  .option('--full-page', 'force full-page screenshots (overrides config)')
  .option('--viewport-only', 'force viewport-only screenshots (overrides config)')
  .option('--mobile', 'also capture a mobile viewport (overrides config)')
  .option('--report-only', 'regenerate report.html for a run without capturing (defaults to the latest run)')
  .option('--pdf', 'also export report.html to report.pdf (e.g. for attaching to a ticket)')
  .option('-r, --run <name>', 'run folder name (default: a new timestamp; with --report-only, defaults to the latest existing run)')
  .option('--concurrency <n>', 'how many URLs to capture in parallel (overrides config)', (v) => parseInt(v, 10))
  .parse(process.argv);

const opts = program.opts();

function applyCliOverrides(config) {
  if (opts.output) config.outputDir = opts.output;
  if (opts.fullPage) config.fullPage = true;
  if (opts.viewportOnly) config.fullPage = false;
  if (opts.mobile) config.mobile = true;
  if (opts.concurrency) config.concurrency = opts.concurrency;
  return config;
}

function buildTasks({ browsers, safariDriver, safariMutex, url, domain, outputDir, viewport, mobileViewport, mobile, fullPage, timeoutMs }) {
  const tasks = [];
  for (const [browserKey, browser] of Object.entries(browsers)) {
    tasks.push({
      browserKey,
      run: () =>
        captureWithRetry({
          label: browserKey,
          browser,
          url,
          viewport,
          fullPage,
          timeoutMs,
          filePath: path.join(outputDir, domain, `${browserKey}.png`),
        }),
    });
    if (mobile) {
      const mobileKey = `${browserKey}-mobile`;
      tasks.push({
        browserKey: mobileKey,
        run: () =>
          captureWithRetry({
            label: mobileKey,
            browser,
            url,
            viewport: mobileViewport,
            fullPage,
            timeoutMs,
            filePath: path.join(outputDir, domain, `${mobileKey}.png`),
          }),
      });
    }
  }

  if (safariDriver) {
    // safaridriver only supports one session at a time, so even though
    // URLs are captured concurrently, Safari's own captures are funneled
    // through safariMutex to run one at a time -- the other browsers are
    // unaffected and still run fully in parallel.
    tasks.push({
      browserKey: 'safari',
      run: () =>
        safariMutex(() =>
          captureSafari(safariDriver, {
            url,
            viewport,
            timeoutMs,
            filePath: path.join(outputDir, domain, 'safari.png'),
          })),
    });
    if (mobile) {
      tasks.push({
        browserKey: 'safari-mobile',
        run: () =>
          safariMutex(() =>
            captureSafari(safariDriver, {
              url,
              viewport: mobileViewport,
              timeoutMs,
              filePath: path.join(outputDir, domain, 'safari-mobile.png'),
            })),
      });
    }
  }

  return tasks;
}

function printSummary(results) {
  logger.info('Run summary:');
  let totalOk = 0;
  let totalFail = 0;
  for (const [domain, site] of Object.entries(results.sites)) {
    const parts = Object.entries(site.browsers).map(([key, entry]) => {
      if (entry.status === 'success') {
        totalOk += 1;
        return logger.colorize('green', `${key} ok`);
      }
      totalFail += 1;
      return logger.colorize('red', `${key} FAILED (${entry.error})`);
    });
    console.log(`  ${domain}: ${parts.join(', ')}`);
  }
  logger.info(`Total: ${totalOk} succeeded, ${totalFail} failed.`);
  return totalFail;
}

async function main() {
  const config = applyCliOverrides(loadConfig(opts.config));
  const baseDir = path.resolve(config.outputDir);

  if (opts.reportOnly) {
    const runName = opts.run || latestRunDir(baseDir);
    if (!runName) {
      logger.error(`No existing run found under ${baseDir}. Run a capture first, or pass --run <name>.`);
      return 1;
    }
    const outputDir = path.join(baseDir, runName);
    const reportPath = generateReport(outputDir);
    logger.success(`Report regenerated at ${reportPath}`);
    if (opts.pdf) {
      const pdfPath = await generatePdf(outputDir);
      logger.success(`PDF exported to ${pdfPath}`);
    }
    return 0;
  }

  // Each capture run gets its own timestamped folder (unless --run pins
  // it to a specific name), so re-running the tool never overwrites a
  // previous run's screenshots.
  const runName = opts.run || timestampSlug();
  const outputDir = path.join(baseDir, runName);
  logger.info(`Run output directory: ${outputDir}`);

  const namedGroups = config.urlGroups.filter((g) => g.group !== null);
  const groupSummary = namedGroups.length > 0 ? ` across ${namedGroups.length} group(s)` : '';
  logger.info(`Loaded ${config.urlCount} URL(s)${groupSummary} from ${opts.config}`);
  logger.info(`Browsers: ${config.browsers.join(', ')} | fullPage=${config.fullPage} | mobile=${config.mobile} | concurrency=${config.concurrency}`);

  const browsers = {};
  for (const key of config.browsers) {
    if (key === 'safari') continue;
    logger.info(`Launching ${key}...`);
    browsers[key] = await LAUNCHERS[key].launch();
  }

  // Safari isn't a Playwright browser -- it's driven separately via
  // Selenium + safaridriver, and only works on macOS with one-time setup.
  // tryStartSafariDriver() never throws: if it's unavailable here, it logs
  // why and returns null so the rest of the run proceeds without it.
  let safariDriver = null;
  let safariMutex = null;
  if (config.browsers.includes('safari')) {
    logger.info('Launching safari (via safaridriver)...');
    safariDriver = await tryStartSafariDriver();
    if (safariDriver) safariMutex = createMutex();
  }

  const results = loadResults(outputDir);

  // Flatten groups into one URL list up front, and pre-register each
  // site's entry in that (declared config) order -- URLs below are then
  // captured with bounded concurrency and can finish in any order, but
  // the report's group/domain ordering stays deterministic regardless.
  const urlTasks = [];
  for (const { group, urls } of config.urlGroups) {
    for (const url of urls) {
      const domain = domainFor(url);
      if (!results.sites[domain]) {
        results.sites[domain] = { url, group, browsers: {} };
      }
      urlTasks.push({ group, url, domain });
    }
  }

  try {
    await runWithConcurrency(urlTasks, config.concurrency, async ({ group, url, domain }) => {
      logger.info(`Capturing ${url}${group ? ` [${group}]` : ''}`);

      const tasks = buildTasks({
        browsers,
        safariDriver,
        safariMutex,
        url,
        domain,
        outputDir,
        viewport: config.viewport,
        mobileViewport: config.mobileViewport,
        mobile: config.mobile,
        fullPage: config.fullPage,
        timeoutMs: config.timeoutMs,
      });

      const outcomes = await Promise.allSettled(tasks.map((t) => t.run()));

      outcomes.forEach((outcome, i) => {
        const browserKey = tasks[i].browserKey;
        const entry = outcome.status === 'fulfilled'
          ? outcome.value
          : { status: 'failed', error: outcome.reason?.message || String(outcome.reason) };

        if (entry.status === 'success') {
          logger.success(`${domain} [${browserKey}] -> ${entry.file} (${entry.durationMs}ms)`);
        } else {
          logger.error(`${domain} [${browserKey}] -> ${entry.error}`);
        }

        recordBrowserResult(results, { domain, url, browser: browserKey, entry, group });
      });

      saveResults(outputDir, results);
    });
  } finally {
    await Promise.all(Object.values(browsers).map((b) => b.close()));
    if (safariDriver) await safariDriver.quit();
  }

  const failedCount = printSummary(results);

  const reportPath = generateReport(outputDir);
  logger.success(`Report written to ${reportPath}`);

  if (opts.pdf) {
    const pdfPath = await generatePdf(outputDir);
    logger.success(`PDF exported to ${pdfPath}`);
  }

  return failedCount > 0 ? 1 : 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    logger.error(err.stack || err.message);
    process.exit(1);
  });

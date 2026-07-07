# browser-screenshot-cli

A CLI tool that takes a list of URLs and captures screenshots of each one
across multiple browsers, so you can visually spot-check cross-browser
rendering issues without opening every browser by hand.

## What it captures

| Browser (config key) | Engine used                          | Notes |
|-----------------------|---------------------------------------|-------|
| `chromium`             | Playwright Chromium                   | Stand-in for Chrome. |
| `firefox`               | Playwright Firefox                    | |
| `webkit`                | Playwright WebKit                     | **Not Safari.** WebKit is a close relative of Safari's engine that Playwright ships for testing, but it is a different build with different versions, extensions, and behavior than the real Safari.app. Use it as a rough approximation only. |
| `safari` (optional)     | Real Safari, via Selenium + `safaridriver` | The only way to automate the *actual* Safari browser. macOS-only, requires manual one-time setup (see [Safari setup](#safari-setup-macos-only)). |

Add `"safari"` to the config's `browsers` list to include it in a normal
`node index.js` run alongside the Playwright browsers — no separate command
needed. If Safari automation isn't available on the machine running the
capture (not macOS, `selenium-webdriver` not installed, or the one-time
setup below hasn't been done), it's **skipped automatically**: you'll see a
warning explaining why, and the rest of the browsers still run normally —
the process won't crash or fail because Safari was unavailable.

`capture-safari.js` still exists as a standalone alternative for capturing
*just* Safari (e.g. to add it to a report you already generated without
re-running the other browsers) — see [Safari setup](#safari-setup-macos-only).

## Setup

```bash
npm install
npx playwright install   # downloads the Chromium/Firefox/WebKit browser binaries
```

(`npm install` also runs `playwright install` automatically via a
`postinstall` hook, but it's safe to run it again manually if browsers are
missing.)

Requires Node.js 18+.

## Usage

```bash
node index.js --config urls.json
```

### CLI options

| Flag | Description | Default |
|------|-------------|---------|
| `-c, --config <path>` | Path to a JSON or YAML config file | `urls.json` |
| `-o, --output <dir>` | Override the config's `outputDir` | from config |
| `--full-page` | Force full-page screenshots | from config |
| `--viewport-only` | Force viewport-only screenshots | from config |
| `--mobile` | Also capture a mobile viewport | from config |
| `--report-only` | Regenerate `report.html` for a run without capturing anything | — |
| `--pdf` | Also export `report.html` to `report.pdf` (handy for attaching to a ticket) | off |
| `-r, --run <name>` | Run folder name under `outputDir`. Default: a fresh timestamp for a capture run, or the latest existing run for `--report-only` | see [Output](#output) |
| `--concurrency <n>` | How many URLs to capture at once | from config (`3`) |

### Config file

JSON (`urls.json`) or YAML (`.yaml`/`.yml`) — pick whichever `--config`
points at. All fields except `urls` are optional and fall back to the
defaults shown:

```json
{
  "urls": {
    "marketing": ["https://example.com", "https://another-site.com"],
    "search": ["https://www.google.com"]
  },
  "browsers": ["chromium", "firefox", "webkit", "safari"],
  "outputDir": "output",
  "fullPage": true,
  "viewport": { "width": 1920, "height": 1080 },
  "mobileViewport": { "width": 390, "height": 844 },
  "mobile": false,
  "timeoutMs": 30000,
  "concurrency": 3
}
```

- `urls` can be an **object mapping group name → array of URLs** (as
  above), or a **flat array of URLs** with no groups
  (`"urls": ["https://example.com"]`) — both are supported. Groups are
  purely organizational: they're shown as section headers in the report
  and logged alongside each capture, but every URL across every group is
  still captured with the same `browsers`/`viewport`/`fullPage`/etc.
  settings from the rest of the config.
- `fullPage: false` captures only the visible viewport instead of scrolling
  the whole page.
- `mobile: true` captures an *additional* screenshot per browser at
  `mobileViewport` size, saved as `{browser}-mobile.png`.
- `timeoutMs` is the per-attempt page load timeout. Each capture is retried
  once on failure (including timeout) before being marked as failed, so a
  single slow load can cost up to `2 * timeoutMs`.
- `concurrency` controls how many URLs are captured **at the same time**
  (regardless of which group they're in) — raise it to speed up large runs,
  lower it if the machine running the capture struggles with memory/CPU
  from too many browser pages open at once. It doesn't affect Safari: only
  one `safaridriver` session can exist at a time, so Safari captures always
  run one at a time behind the scenes no matter what `concurrency` is set
  to — the other browsers are unaffected and still run at full concurrency.

See [`urls.json`](./urls.json) (grouped), [`urls.sample.yaml`](./urls.sample.yaml)
(grouped, YAML), and [`urls.flat.sample.json`](./urls.flat.sample.json) (flat,
no groups) for ready-to-edit examples.

## Output

Every capture run gets its own timestamped folder under `outputDir`, so
re-running the tool never overwrites a previous run's screenshots:

```
output/
  run-2026-07-07T14-32-05Z/
    example.com/
      chromium.png
      firefox.png
      webkit.png
      safari.png            # only if "safari" was captured
      chromium-mobile.png    # only if mobile: true
    another-site.com/
      ...
    results.json            # machine-readable results for this run
    report.html             # human-readable side-by-side report for this run
  run-2026-07-08T09-10-41Z/
    ...
```

The folder name is the UTC timestamp the run started, prefixed with
`run-` (colons stripped so it's filesystem-safe everywhere). Pin it to a
specific name instead with `-r, --run <name>`.

Commands that don't capture anything new — `--report-only`,
`capture-safari.js` — default to the **latest** existing run folder
instead of creating a new one, so:

```bash
node index.js --config urls.json               # captures into a new run-<timestamp>/
node capture-safari.js --config urls.json       # adds safari.png into that same latest run
node index.js --config urls.json --report-only  # regenerates that run's report.html
```

all naturally operate on the same run without needing to pass its
timestamp around. Use `--run <name>` on any of them to target a specific
older run instead of the latest one.

## Behavior

- All configured browsers for a given URL are captured **in parallel**,
  and up to `concurrency` URLs (across groups) run at the same time —
  so a run isn't limited to one URL at a time, but also isn't limited to
  one group at a time; whichever URLs are next in the config get picked
  up as soon as a concurrency slot frees up.
- Each browser is launched once and reused across all URLs (rather than
  relaunching per page) for speed — Playwright supports many concurrent
  pages per browser instance, so this is safe under concurrency.
- Report and log ordering (grouped by config declaration order) doesn't
  depend on which URL happens to finish first — that's fixed up front,
  independent of capture completion order.
- A failed or timed-out load is **retried once**. If the retry also fails,
  that URL/browser combination is recorded as `failed` with the error
  message — the rest of the run continues unaffected.
- `results.json` is written after every URL, so a crash partway through
  still leaves usable partial results and a regenerable report
  (`--report-only`).
- The process exits with code `1` if any capture ultimately failed, `0`
  otherwise — useful for CI.

## Report

After a run, open `output/run-<timestamp>/report.html` in a browser (the
path is logged at the end of the run). Each row is a URL; each column is
a browser, showing a thumbnail of that capture (click to open full-size)
or a red "FAILED" badge with the error message if it didn't succeed. If
the config groups URLs, each group gets its own section header row in
the table, in the order the groups are declared in the config. Ungrouped
(flat-array) configs skip the section headers entirely, so single-group
runs still look exactly as before.

Pass `--pdf` (to `index.js`, `capture-safari.js`, or `--report-only`) to
also export the same report to `report.pdf` in that run's folder — a
single landscape A3 PDF, generated by printing `report.html` with
headless Chromium. Useful for attaching a snapshot of a run to a ticket
instead of a link to a local file. Regenerate it any time without
recapturing (defaults to the latest run):

```bash
node index.js --config urls.json --report-only --pdf
```

## Safari setup (macOS only)

Real Safari automation doesn't go through Playwright — it uses Apple's own
`safaridriver`, via Selenium. One-time setup on the Mac running the script:

1. In Safari: **Safari > Settings > Advanced**, enable **"Show features for
   web developers"**.
2. In the now-visible **Develop** menu: enable **"Allow Remote
   Automation"**.
3. In a terminal, run once: `safaridriver --enable` (may prompt for your
   password).

Once that's done, add `"safari"` to `browsers` in the config and run
`index.js` as usual — it captures Safari alongside the other browsers:

```bash
node index.js --config urls.json
```

Or capture just Safari as a separate step with `capture-safari.js` (handy
for adding Safari to a report you already generated, without re-running the
other browsers):

```bash
node capture-safari.js --config urls.json
```

Notes:

- Real Safari automation only works on macOS, and only one `safaridriver`
  session can run at a time on a given machine (don't run it concurrently
  with another Selenium/Safari session).
- If Safari automation isn't set up or available, `index.js` **skips it
  automatically** — you'll see a warning explaining why (wrong OS, missing
  `selenium-webdriver`, or Remote Automation not enabled), and the rest of
  the run still completes normally with exit code reflecting only the
  browsers that did run. `capture-safari.js`, whose only job is Safari,
  fails loudly (non-zero exit) instead, since there'd be nothing else for
  it to do.
- SafariDriver has no full-page screenshot API, so Safari captures are
  always **viewport-only**, regardless of the `fullPage` config setting.
- `capture-safari.js` defaults to the **latest** run folder (see
  [Output](#output)), so running it after `index.js` merges Safari into
  that same run's `results.json`/`report.html` without any extra flags.
  Pass `--run <name>` to target an older run instead.

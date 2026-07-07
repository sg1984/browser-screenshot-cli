const fs = require('fs');
const path = require('path');
const { loadResults } = require('./results');

const BROWSER_ORDER = ['chromium', 'firefox', 'webkit', 'safari'];

function columnOrder(allKeys) {
  const ordered = [];
  for (const base of BROWSER_ORDER) {
    if (allKeys.has(base)) ordered.push(base);
    const mobileKey = `${base}-mobile`;
    if (allKeys.has(mobileKey)) ordered.push(mobileKey);
  }
  for (const key of allKeys) {
    if (!ordered.includes(key)) ordered.push(key);
  }
  return ordered;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function cellHtml(domain, browserKey, entry) {
  const label = escapeHtml(browserKey);
  if (!entry) {
    return `<td class="cell cell--missing"><div class="label">${label}</div><div class="missing">not captured</div></td>`;
  }
  if (entry.status === 'success') {
    const src = `${encodeURIComponent(domain)}/${encodeURIComponent(entry.file)}`;
    return `
      <td class="cell cell--success">
        <div class="label">${label}</div>
        <a href="${src}" target="_blank" rel="noopener">
          <img src="${src}" alt="${label} screenshot of ${escapeHtml(domain)}" />
        </a>
        <div class="meta">${entry.durationMs ? `${entry.durationMs}ms` : ''}</div>
      </td>`;
  }
  return `
    <td class="cell cell--failed">
      <div class="label">${label}</div>
      <div class="badge">FAILED</div>
      <div class="error">${escapeHtml(entry.error || 'Unknown error')}</div>
    </td>`;
}

/**
 * Buckets domains by their declared config group, preserving the order
 * groups and domains first appeared in (i.e. the order they're declared
 * in the config), rather than sorting alphabetically.
 */
function groupDomains(sites) {
  const order = [];
  const buckets = new Map();
  for (const domain of Object.keys(sites)) {
    const groupName = sites[domain].group || null;
    if (!buckets.has(groupName)) {
      buckets.set(groupName, []);
      order.push(groupName);
    }
    buckets.get(groupName).push(domain);
  }
  return order.map((name) => ({ name, domains: buckets.get(name) }));
}

function rowHtml(domain, site, columns) {
  const cells = columns.map((key) => cellHtml(domain, key, site.browsers[key])).join('\n');
  return `
      <tr>
        <th scope="row" class="url-cell">
          <div class="domain">${escapeHtml(domain)}</div>
          <a class="url" href="${escapeHtml(site.url)}" target="_blank" rel="noopener">${escapeHtml(site.url)}</a>
        </th>
        ${cells}
      </tr>`;
}

function generateReport(outputDir) {
  const results = loadResults(outputDir);
  const domains = Object.keys(results.sites);

  const allKeys = new Set();
  for (const domain of domains) {
    for (const key of Object.keys(results.sites[domain].browsers)) {
      allKeys.add(key);
    }
  }
  const columns = columnOrder(allKeys);
  const totalColumns = columns.length + 1; // +1 for the URL column

  const groups = groupDomains(results.sites);
  const showGroupHeaders = groups.length > 1 || (groups.length === 1 && groups[0].name !== null);

  const rows = groups.map(({ name, domains: groupDomainList }) => {
    const header = showGroupHeaders
      ? `<tr class="group-row"><th colspan="${totalColumns}" class="group-header">${escapeHtml(name || 'Ungrouped')}</th></tr>`
      : '';
    const bodyRows = groupDomainList.map((domain) => rowHtml(domain, results.sites[domain], columns)).join('\n');
    return header + bodyRows;
  }).join('\n');

  const headerCells = columns.map((c) => `<th scope="col">${escapeHtml(c)}</th>`).join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Cross-Browser Screenshot Report</title>
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  :root { color-scheme: light dark; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 2rem; background: #f6f7f9; color: #1a1a1a; }
  h1 { font-size: 1.4rem; margin-bottom: 0.25rem; }
  .generated { color: #666; margin-bottom: 1.5rem; font-size: 0.85rem; }
  table { border-collapse: collapse; width: 100%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
  th, td { border: 1px solid #e2e2e2; padding: 0.75rem; text-align: left; vertical-align: top; }
  thead th { background: #fafafa; position: sticky; top: 0; text-transform: capitalize; }
  .url-cell { min-width: 200px; max-width: 240px; }
  .domain { font-weight: 600; margin-bottom: 0.25rem; word-break: break-word; }
  .url { font-size: 0.8rem; color: #0066cc; word-break: break-all; }
  .cell { min-width: 220px; }
  .label { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.03em; color: #888; margin-bottom: 0.4rem; }
  .cell img { max-width: 100%; height: auto; max-height: 260px; object-fit: cover; object-position: top; border: 1px solid #ddd; border-radius: 4px; }
  .meta { font-size: 0.7rem; color: #999; margin-top: 0.25rem; }
  .cell--failed { background: #fff5f5; }
  .badge { display: inline-block; background: #d92626; color: #fff; font-size: 0.7rem; font-weight: 600; padding: 0.15rem 0.5rem; border-radius: 3px; margin-bottom: 0.35rem; }
  .error { font-size: 0.75rem; color: #991b1b; word-break: break-word; }
  .cell--missing { background: #fafafa; color: #aaa; }
  .missing { font-size: 0.8rem; font-style: italic; }
  .group-header { background: #eef2ff; color: #3730a3; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.05em; padding: 0.6rem 0.75rem; border-top: 2px solid #c7d2fe; }

  @media print {
    body { background: #fff; padding: 0.5rem; }
    table { box-shadow: none; }
    thead th { position: static; }
    tr { page-break-inside: avoid; }
    .cell { min-width: 160px; }
    .cell img { max-height: 180px; }
  }
</style>
</head>
<body>
  <h1>Cross-Browser Screenshot Report</h1>
  <div class="generated">Generated ${escapeHtml(results.generatedAt || new Date().toISOString())} &middot; ${domains.length} URL(s)</div>
  <table>
    <thead>
      <tr>
        <th scope="col">URL</th>
        ${headerCells}
      </tr>
    </thead>
    <tbody>
      ${rows || '<tr><td colspan="99">No results yet.</td></tr>'}
    </tbody>
  </table>
</body>
</html>
`;

  const reportPath = path.join(outputDir, 'report.html');
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(reportPath, html);
  return reportPath;
}

module.exports = { generateReport };

const path = require('path');
const { chromium } = require('playwright');

/**
 * Renders report.html to a PDF via a headless Chromium page.pdf() call.
 * Uses its own dedicated Chromium instance (Firefox/WebKit can't export
 * PDFs in Playwright), independent of whichever browsers the run captured.
 */
async function generatePdf(outputDir) {
  const htmlPath = path.join(outputDir, 'report.html');
  const pdfPath = path.join(outputDir, 'report.pdf');

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`file://${htmlPath}`, { waitUntil: 'networkidle' });
    await page.pdf({
      path: pdfPath,
      format: 'A3',
      landscape: true,
      printBackground: true,
      margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' },
    });
    return pdfPath;
  } finally {
    await browser.close();
  }
}

module.exports = { generatePdf };

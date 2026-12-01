import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSXNS from 'xlsx';

const XLSX = XLSXNS.default ?? XLSXNS;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.LIVE_URL || 'https://1654373520-1654373520.github.io/central-kitchen-bom/';
const ROOT = process.cwd();
const SHOTS = path.join(ROOT, 'screenshots');
const OUT = path.join(ROOT, 'test-output');
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT FAILED: ${message}`);
}
const log = (message) => console.log(`\n[STEP] ${message}`);

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const errors = [];

try {
  log(`Load live site ${BASE}`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, acceptDownloads: true });
  const page = await context.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  const response = await page.goto(BASE, { waitUntil: 'networkidle' });
  assert(response?.status() === 200, `page HTTP 200, got ${response?.status()}`);
  await page.waitForTimeout(700);
  assert(await page.title() === '每日酱料及腌制物料登记', `title, got ${await page.title()}`);
  assert(await page.locator('.recipe-card').count() === 22, '22 sauce cards on live site');
  await page.screenshot({ path: path.join(SHOTS, '12-live-site.png'), fullPage: true });

  log('Add a live record');
  await page.locator('.recipe-card').filter({ has: page.locator('.recipe-name', { hasText: /^A料（节瓜）$/ }) }).click();
  await page.locator('input[aria-label="实际调配重量（kg）"]').fill('50');
  await page.getByRole('button', { name: '0.5×', exact: true }).click();
  await page.getByRole('button', { name: /添加记录/ }).click();
  await page.waitForTimeout(400);
  assert(await page.locator('.record-row').count() === 1, 'live record added');

  log('Open live stats and generate share link');
  await page.locator('.main-nav .nav-item').filter({ hasText: '统计分析' }).click();
  await page.waitForTimeout(500);
  const statsText = await page.locator('.stats-table tbody').innerText();
  assert(statsText.includes('300'), `live stats salt 300, got ${statsText}`);
  await page.getByRole('button', { name: /生成分享链接/ }).click();
  const shareUrl = await page.locator('#share-url-textarea').inputValue();
  assert(shareUrl.startsWith('https://1654373520-1654373520.github.io/central-kitchen-bom/#share='), `live share URL base, got ${shareUrl.slice(0, 90)}`);
  assert(shareUrl.length < 12000, `live share URL length ${shareUrl.length}`);
  await page.keyboard.press('Escape');

  log('Open live share URL in a clean browser context');
  const officeContext = await browser.newContext({ viewport: { width: 1440, height: 1100 }, acceptDownloads: true });
  const officePage = await officeContext.newPage();
  await officePage.goto(shareUrl, { waitUntil: 'networkidle' });
  await officePage.waitForTimeout(600);
  assert(await officePage.locator('.share-banner').isVisible(), 'live share banner visible');
  assert((await officePage.locator('.stats-table tbody').innerText()).includes('300'), 'live share salt 300');
  await officePage.screenshot({ path: path.join(SHOTS, '13-live-share.png'), fullPage: true });

  log('Download live Excel');
  const [download] = await Promise.all([
    officePage.waitForEvent('download'),
    officePage.getByRole('button', { name: /下载 Excel/ }).first().click(),
  ]);
  const xlsxPath = path.join(OUT, 'live-excel.xlsx');
  await download.saveAs(xlsxPath);
  const wb = XLSX.read(fs.readFileSync(xlsxPath), { type: 'buffer' });
  assert(wb.SheetNames.length === 5, `live Excel 5 sheets, got ${wb.SheetNames.length}`);
  const summary = XLSX.utils.sheet_to_json(wb.Sheets['当日基础调料总消耗']);
  assert(summary.find((row) => row['调料名称'] === '盐')['总消耗'] === 300, 'live Excel salt 300');

  log('Check recipe review checklist asset');
  const reviewResponse = await officePage.request.get(new URL('recipe-review.xlsx', BASE).toString());
  assert(reviewResponse.status() === 200, `recipe-review.xlsx HTTP 200, got ${reviewResponse.status()}`);
  assert((await reviewResponse.body()).length > 20000, 'review checklist not empty');

  assert(errors.length === 0, `browser console errors: ${errors.join(' | ')}`);
  console.log('\n[RESULT] LIVE E2E PASSED');
  console.log(JSON.stringify({ base: BASE, shareUrlLength: shareUrl.length, sheets: wb.SheetNames, errors }, null, 2));
  await officeContext.close();
  await context.close();
} finally {
  await browser.close();
}

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSXNS from 'xlsx';
const XLSX = XLSXNS.default ?? XLSXNS;

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'http://127.0.0.1:4173/';
const ROOT = process.cwd();
const SHOTS = path.join(ROOT, 'screenshots');
const OUT = path.join(ROOT, 'test-output');
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT FAILED: ${message}`);
}

function log(step) {
  console.log(`\n[STEP] ${step}`);
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (error) => errors.push(error.message));

try {
  log('Load entry page');
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  assert(await page.locator('.recipe-card').count() > 10, 'recipe cards rendered');
  await page.screenshot({ path: path.join(SHOTS, '01-entry-desktop.png'), fullPage: true });

  log('Add sauce record with 0.5x multiplier');
  const sauceCard = page.locator('.recipe-card').filter({ has: page.locator('.recipe-name', { hasText: /^A料（节瓜）$/ }) });
  await sauceCard.click();
  await page.locator('.entry-form-modal').waitFor({ state: 'visible' });
  await page.locator('input[aria-label="实际调配重量（kg）"]').fill('50');
  await page.getByRole('button', { name: '0.5×', exact: true }).click();
  const saltRow = page.locator('.bom-table tbody tr').filter({ hasText: /^盐/ });
  const saltText = await saltRow.innerText();
  assert(saltText.includes('300'), `sauce salt computed 300g, got: ${saltText}`);
  await page.screenshot({ path: path.join(SHOTS, '02-sauce-modal.png') });
  await page.getByRole('button', { name: /添加记录/ }).click();
  await page.waitForTimeout(300);
  assert(await page.locator('.record-row').count() === 1, 'one sauce record added');

  log('Add marinade record 150kg');
  await page.getByRole('tab', { name: /肉类腌制/ }).click();
  const ribCard = page.locator('.recipe-card').filter({ has: page.locator('.recipe-name', { hasText: /^排骨$/ }) });
  await ribCard.click();
  await page.locator('.entry-form-modal').waitFor({ state: 'visible' });
  await page.locator('input[aria-label="实际腌制肉量（kg）"]').fill('150');
  const marinadeText = await page.locator('.entry-form-modal').innerText();
  assert(marinadeText.includes('2 倍'), 'marinade factor shows 2x');
  await page.getByRole('button', { name: /添加记录/ }).click();
  await page.waitForTimeout(300);
  assert(await page.locator('.record-row').count() === 2, 'two records total');

  log('Reload and verify localStorage persistence');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  assert(await page.locator('.record-row').count() === 2, 'records persist after refresh');

  log('Open stats and verify salt aggregation 300 + 400 = 700g');
  await page.locator('.main-nav .nav-item').filter({ hasText: '统计分析' }).click();
  await page.waitForTimeout(400);
  const statText = await page.locator('.stat-grid').innerText();
  assert(statText.includes('2'), 'stats has 2 records');
  const statsSalt = page.locator('.stats-table tbody tr').filter({ hasText: /盐/ }).first();
  const statsSaltText = await statsSalt.innerText();
  assert(statsSaltText.includes('300') && statsSaltText.includes('400') && statsSaltText.includes('700'), `stats salt 300/400/700, got: ${statsSaltText}`);
  await page.screenshot({ path: path.join(SHOTS, '03-stats-desktop.png'), fullPage: true });

  log('Generate share link and open in a separate browser page');
  await page.getByRole('button', { name: /生成分享链接/ }).click();
  await page.locator('#share-url-textarea').waitFor({ state: 'visible' });
  const shareUrl = await page.locator('#share-url-textarea').inputValue();
  assert(shareUrl.includes('#share='), 'share URL contains hash payload');
  assert(shareUrl.length < 12000, `share URL within limit (${shareUrl.length})`);
  await page.screenshot({ path: path.join(SHOTS, '04-share-modal.png') });
  const officeContext = await browser.newContext({ viewport: { width: 1440, height: 1100 }, acceptDownloads: true });
  const sharePage = await officeContext.newPage();
  await sharePage.goto(shareUrl, { waitUntil: 'networkidle' });
  await sharePage.waitForTimeout(400);
  assert(await sharePage.locator('.share-banner').isVisible(), 'share page shows read-only banner');
  const shareStats = await sharePage.locator('.stat-grid').innerText();
  assert(shareStats.includes('2'), 'share snapshot has 2 records');
  const shareSalt = await sharePage.locator('.stats-table tbody tr').filter({ hasText: /盐/ }).first().innerText();
  assert(shareSalt.includes('700'), `share salt total 700, got: ${shareSalt}`);
  await sharePage.screenshot({ path: path.join(SHOTS, '05-share-page.png'), fullPage: true });

  log('Download Excel from share page and inspect worksheets');
  const [download] = await Promise.all([
    sharePage.waitForEvent('download'),
    sharePage.getByRole('button', { name: /下载 Excel/ }).first().click(),
  ]);
  const xlsxPath = path.join(OUT, '每日物料消耗统计_2026-12-01.xlsx');
  await download.saveAs(xlsxPath);
  const workbook = XLSX.read(fs.readFileSync(xlsxPath), { type: 'buffer' });
  assert(JSON.stringify(workbook.SheetNames) === JSON.stringify(['当日基础调料总消耗', '复合酱料调配明细', '肉类腌制明细', '原始录入记录', '导出说明']), `Excel sheets: ${workbook.SheetNames.join(',')}`);
  const summaryRows = XLSX.utils.sheet_to_json(workbook.Sheets['当日基础调料总消耗']);
  const excelSalt = summaryRows.find((row) => row['调料名称'] === '盐');
  assert(excelSalt['总消耗'] === 700, `Excel salt total 700, got: ${JSON.stringify(excelSalt)}`);
  const meatRows = XLSX.utils.sheet_to_json(workbook.Sheets['肉类腌制明细']);
  assert(meatRows[0]['标准肉量(kg)'] === 75, `share Excel keeps standard meat 75, got: ${JSON.stringify(meatRows[0])}`);
  fs.writeFileSync(path.join(OUT, 'excel-check.json'), JSON.stringify({ sheets: workbook.SheetNames, salt: excelSalt, meat: meatRows[0] }, null, 2));
  await sharePage.close();
  await officeContext.close();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);

  log('Edit sauce record to 25kg, stats should update to 150 + 400 = 550g');
  await page.locator('.main-nav .nav-item').filter({ hasText: '车间录入' }).click();
  await page.waitForTimeout(300);
  const firstRecord = page.locator('.record-row').filter({ hasText: 'A料（节瓜）' });
  await firstRecord.getByRole('button', { name: '修改记录' }).click();
  await page.locator('.entry-form-modal').waitFor({ state: 'visible' });
  await page.locator('input[aria-label="实际调配重量（kg）"]').fill('25');
  await page.getByRole('button', { name: /保存修改/ }).click();
  await page.waitForTimeout(300);
  await page.locator('.main-nav .nav-item').filter({ hasText: '统计分析' }).click();
  await page.waitForTimeout(300);
  const editedSalt = await page.locator('.stats-table tbody tr').filter({ hasText: /盐/ }).first().innerText();
  assert(editedSalt.includes('550'), `edited salt total 550, got: ${editedSalt}`);

  log('Change live recipe batch weight; history snapshot must not change');
  await page.locator('.main-nav .nav-item').filter({ hasText: '配方管理' }).click();
  await page.waitForTimeout(300);
  const sauceAdminRow = page.locator('.admin-table tbody tr').filter({ hasText: 'A料（节瓜）' });
  await sauceAdminRow.getByRole('button', { name: /编辑/ }).click();
  await page.locator('.modal').waitFor({ state: 'visible' });
  const batchInput = page.locator('.modal').locator('input[placeholder="留空则录入时按标准配方倍率"]');
  await batchInput.fill('50');
  await page.getByRole('button', { name: /保存配方/ }).click();
  await page.waitForTimeout(400);
  await page.locator('.main-nav .nav-item').filter({ hasText: '统计分析' }).click();
  await page.waitForTimeout(300);
  const afterRecipeSalt = await page.locator('.stats-table tbody tr').filter({ hasText: /盐/ }).first().innerText();
  assert(afterRecipeSalt.includes('550'), `history salt stays 550 after recipe edit, got: ${afterRecipeSalt}`);

  log('Delete marinade record; stats should update to 150g');
  await page.locator('.main-nav .nav-item').filter({ hasText: '车间录入' }).click();
  await page.waitForTimeout(300);
  const ribRecord = page.locator('.record-row').filter({ hasText: '排骨' });
  await ribRecord.getByRole('button', { name: '删除记录' }).click();
  await page.getByRole('button', { name: '确认删除' }).click();
  await page.waitForTimeout(300);
  assert(await page.locator('.record-row').count() === 1, 'one record after delete');
  await page.locator('.main-nav .nav-item').filter({ hasText: '统计分析' }).click();
  await page.waitForTimeout(300);
  const deletedSalt = await page.locator('.stats-table tbody tr').filter({ hasText: /盐/ }).first().innerText();
  assert(deletedSalt.includes('150'), `deleted salt total 150, got: ${deletedSalt}`);

  log('Add a new sauce record against the now-configured 50kg batch');
  await page.locator('.main-nav .nav-item').filter({ hasText: '车间录入' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('tab', { name: /复合酱料调配/ }).click();
  const sauceCardAgain = page.locator('.recipe-card').filter({ has: page.locator('.recipe-name', { hasText: /^A料（节瓜）$/ }) });
  await sauceCardAgain.click();
  await page.locator('input[aria-label="实际调配重量（kg）"]').fill('50');
  const newSaltText = await page.locator('.bom-table tbody tr').filter({ hasText: /^盐/ }).innerText();
  assert(newSaltText.includes('600'), `new batch-mode salt 600, got: ${newSaltText}`);
  await page.getByRole('button', { name: /添加记录/ }).click();
  await page.waitForTimeout(300);
  assert(await page.locator('.record-row').count() === 2, 'two records after second sauce add');

  log('Mobile screenshot');
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const mobilePage = await mobile.newPage();
  await mobilePage.goto(BASE, { waitUntil: 'networkidle' });
  await mobilePage.waitForTimeout(500);
  await mobilePage.screenshot({ path: path.join(SHOTS, '06-entry-mobile.png'), fullPage: true });
  await mobilePage.locator('.mobile-nav button').filter({ hasText: '统计' }).click();
  await mobilePage.waitForTimeout(300);
  await mobilePage.screenshot({ path: path.join(SHOTS, '07-stats-mobile.png'), fullPage: true });
  await mobile.close();

  log('Data page backup export');
  await page.locator('.main-nav .nav-item').filter({ hasText: '数据与备份' }).click();
  await page.waitForTimeout(300);
  const [backupDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /导出完整备份/ }).first().click(),
  ]);
  const backupPath = path.join(OUT, 'backup.json');
  await backupDownload.saveAs(backupPath);
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  assert(backup.kind === 'backup' && backup.state.entries.length === 2, 'backup contains two entries');

  log('Test oversized share URL fallback and JSON import');
  await page.evaluate(() => {
    const key = 'central-kitchen-bom:state:v1';
    const state = JSON.parse(localStorage.getItem(key));
    const base = state.entries;
    const template = base[0];
    const extras = Array.from({ length: 60 }, (_, index) => ({
      ...template,
      id: `rec-overflow-${index}`,
      createdAt: new Date(Date.now() + index * 1000).toISOString(),
      updatedAt: new Date(Date.now() + index * 1000).toISOString(),
    }));
    state.entries = [...base, ...extras];
    state.updatedAt = new Date().toISOString();
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  await page.locator('.main-nav .nav-item').filter({ hasText: '统计分析' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /生成分享链接/ }).click();
  await page.locator('#share-url-textarea').waitFor({ state: 'visible' });
  await page.waitForTimeout(200);
  const overflowUrl = await page.locator('#share-url-textarea').inputValue();
  assert(overflowUrl.length > 12000, `overflow URL is over 12000 chars (${overflowUrl.length})`);
  const overflowAlert = await page.locator('.alert-danger').filter({ hasText: '链接过长' }).isVisible();
  assert(overflowAlert, 'overflow warning shown');
  const copyDisabled = await page.getByRole('button', { name: /复制链接/ }).isDisabled();
  assert(copyDisabled, 'copy button disabled for oversized URL');
  await page.screenshot({ path: path.join(SHOTS, '08-share-overflow.png') });
  const [shareJsonDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /下载 JSON/ }).click(),
  ]);
  const shareJsonPath = path.join(OUT, '分享数据_2026-12-01.json');
  await shareJsonDownload.saveAs(shareJsonPath);
  const shareFile = JSON.parse(fs.readFileSync(shareJsonPath, 'utf8'));
  assert(shareFile.kind === 'snapshot' && shareFile.records.length === 62, `fallback JSON has 62 records, got ${shareFile.records.length}`);
  await page.keyboard.press('Escape');
  await page.locator('.main-nav .nav-item').filter({ hasText: '数据与备份' }).click();
  await page.waitForTimeout(300);
  await page.locator('input[type="file"]').setInputFiles(shareJsonPath);
  await page.waitForTimeout(500);
  assert(await page.locator('.share-banner').isVisible(), 'imported JSON opens read-only share page');
  assert((await page.locator('.stat-grid').innerText()).includes('62'), 'imported share page shows 62 records');

  log('Tablet 800px navigation');
  const tablet = await browser.newContext({ viewport: { width: 800, height: 1100 } });
  const tabletPage = await tablet.newPage();
  await tabletPage.goto(BASE, { waitUntil: 'networkidle' });
  await tabletPage.waitForTimeout(300);
  assert(await tabletPage.locator('.mobile-nav').isVisible(), 'tablet shows bottom navigation');
  await tabletPage.screenshot({ path: path.join(SHOTS, '09-tablet-800.png') });
  await tablet.close();

  assert(errors.length === 0, `browser console errors: ${errors.join(' | ')}`);
  console.log('\n[RESULT] E2E PASSED');
  console.log(JSON.stringify({ shareUrlLength: shareUrl.length, overflowUrlLength: overflowUrl.length, excelSalt: excelSalt['总消耗'], screenshots: fs.readdirSync(SHOTS), errors }, null, 2));
} finally {
  await browser.close();
}

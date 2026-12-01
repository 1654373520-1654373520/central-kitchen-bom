import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'http://127.0.0.1:4173/';
const ROOT = process.cwd();
const SHOTS = path.join(ROOT, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT FAILED: ${message}`);
}
const log = (message) => console.log(`\n[STEP] ${message}`);

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
const page = await context.newPage();
const errors = [];
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
page.on('pageerror', (error) => errors.push(error.message));

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  log('Open recipe management');
  await page.locator('.main-nav .nav-item').filter({ hasText: '配方管理' }).click();
  await page.waitForTimeout(400);
  assert((await page.locator('.recipe-admin-summary').innerText()).includes('22'), '22 sauces shown');
  assert((await page.locator('.recipe-admin-summary').innerText()).includes('36'), '36 marinades shown');
  await page.screenshot({ path: path.join(SHOTS, '10-recipes-desktop.png'), fullPage: true });

  log('Create a new sauce with a batch yield and one ingredient');
  await page.getByRole('button', { name: /新增酱料/ }).click();
  await page.locator('.modal').waitFor({ state: 'visible' });
  await page.locator('input[placeholder="例如：红烧肉酱 / 蒜香排骨"]').fill('测试酱料（自动化）');
  await page.locator('input[placeholder="留空则录入时按标准配方倍率"]').fill('10');
  await page.getByRole('button', { name: /添加一行/ }).click();
  const row = page.locator('.ingredient-edit-row').first();
  await row.locator('input[placeholder="调料名称"]').fill('测试盐');
  await row.locator('input[placeholder="留空=待确认"]').fill('100');
  await page.locator('.modal-footer').getByRole('button', { name: /保存配方/ }).click();
  await page.waitForTimeout(500);
  const rowText = await page.locator('.admin-table tbody tr').filter({ hasText: '测试酱料（自动化）' }).innerText();
  assert(rowText.includes('10 kg'), `new sauce batch yield 10kg, got: ${rowText}`);
  assert(rowText.includes('1 项'), `new sauce has one ingredient, got: ${rowText}`);

  log('Edit the new sauce to v2 and verify version bump');
  const newRow = page.locator('.admin-table tbody tr').filter({ hasText: '测试酱料（自动化）' });
  await newRow.getByRole('button', { name: /编辑/ }).click();
  await page.locator('.modal').waitFor({ state: 'visible' });
  await page.locator('input[placeholder="例如：红烧肉酱 / 蒜香排骨"]').fill('测试酱料（自动化）v2');
  await page.locator('.modal-footer').getByRole('button', { name: /保存配方/ }).click();
  await page.waitForTimeout(500);
  const editedRow = page.locator('.admin-table tbody tr').filter({ hasText: '测试酱料（自动化）v2' });
  assert(await editedRow.count() === 1, 'edited sauce row visible');

  log('Delete the test sauce');
  await editedRow.getByRole('button', { name: '删除配方' }).click();
  await page.getByRole('button', { name: '确认删除' }).click();
  await page.waitForTimeout(400);
  assert(await page.locator('.admin-table tbody tr').filter({ hasText: '测试酱料（自动化）' }).count() === 0, 'test sauce removed');

  log('Open data page and check backup controls');
  await page.locator('.main-nav .nav-item').filter({ hasText: '数据与备份' }).click();
  await page.waitForTimeout(400);
  assert(await page.getByRole('button', { name: /导出完整备份/ }).first().isVisible(), 'backup button visible');
  assert(await page.getByRole('link', { name: /配方核对清单/ }).isVisible(), 'review checklist link visible');
  await page.screenshot({ path: path.join(SHOTS, '11-data-desktop.png'), fullPage: true });

  const backupPath = path.join(ROOT, 'test-output', 'backup.json');
  if (fs.existsSync(backupPath)) {
    log('Import full backup JSON and restore records');
    await page.locator('input[type="file"]').setInputFiles(backupPath);
    await page.locator('.modal').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: '替换本机' }).click();
    await page.waitForTimeout(500);
    await page.locator('.main-nav .nav-item').filter({ hasText: '车间录入' }).click();
    await page.waitForTimeout(300);
    assert(await page.locator('.record-row').count() === 2, 'backup restore brings back 2 records');
  }

  assert(errors.length === 0, `browser console errors: ${errors.join(' | ')}`);
  console.log('\n[RESULT] ADMIN E2E PASSED');
  console.log(JSON.stringify({ errors }, null, 2));
} finally {
  await browser.close();
}

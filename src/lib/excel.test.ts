import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { MarinadeRecipe, SauceRecipe } from '../types';
import { SEED_MARINADES, SEED_SAUCES } from './seed';
import { createEntry } from './bom';
import { buildDailyWorkbook, dailyFileName, workbookToArrayBuffer } from './excel';

function entries() {
  const sauce = structuredClone(SEED_SAUCES.find((item) => item.name === 'A料（节瓜）')!) as SauceRecipe;
  sauce.standardBatchWeight = 100;
  const marinade = structuredClone(SEED_MARINADES.find((item) => item.name === '排骨')!) as MarinadeRecipe;
  return [
    createEntry(sauce, 50, '2026-12-01'),
    createEntry(marinade, 150, '2026-12-01'),
  ];
}

describe('Excel export', () => {
  it('creates the required four worksheets plus an explanation sheet', () => {
    const wb = buildDailyWorkbook('2026-12-01', entries());
    expect(wb.SheetNames).toEqual([
      '当日基础调料总消耗',
      '复合酱料调配明细',
      '肉类腌制明细',
      '原始录入记录',
      '导出说明',
    ]);
  });

  it('writes Chinese headers and numeric cells', () => {
    const wb = buildDailyWorkbook('2026-12-01', entries());
    const summary = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['当日基础调料总消耗']);
    expect(summary[0]['调料名称']).toBeTruthy();
    expect(summary[0]['单位']).toBeTruthy();
    const salt = summary.find((row) => row['调料名称'] === '盐');
    expect(salt?.['总消耗']).toBe(700);
    expect(salt?.['复合酱料消耗']).toBe(300);
    expect(salt?.['腌制消耗']).toBe(400);
  });

  it('round-trips through xlsx bytes', () => {
    const wb = buildDailyWorkbook('2026-12-01', entries());
    const buffer = workbookToArrayBuffer(wb);
    const reread = XLSX.read(buffer, { type: 'array' });
    expect(reread.SheetNames).toHaveLength(5);
    const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(reread.Sheets['原始录入记录']);
    expect(records).toHaveLength(2);
    expect(records[0]['类型']).toMatch(/复合酱料|肉类腌制/);
  });

  it('uses the required file name format', () => {
    expect(dailyFileName('2026-12-01')).toBe('每日物料消耗统计_2026-12-01.xlsx');
  });
});

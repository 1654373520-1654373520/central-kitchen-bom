import * as XLSX from 'xlsx';
import type { AggregateRow, Entry, ShareEntry } from '../types';
import { aggregateEntries } from './bom';
import { formatDateTime, formatTime } from './date';
import { formatNumber } from './format';

type AnyEntry = Entry | ShareEntry;

const HEADER_FILL = '1F4E78';

function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value);
}

function displayWidth(value: unknown): number {
  const text = asText(value);
  let width = 0;
  for (const ch of text) {
    width += /[\u4e00-\u9fff\uff00-\uffef]/.test(ch) ? 2 : 1;
  }
  return width;
}

function setWidths(ws: XLSX.WorkSheet, rows: unknown[][]): void {
  const widths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, index) => {
      const w = Math.min(Math.max(displayWidth(cell) + 2, 10), 48);
      widths[index] = Math.max(widths[index] ?? 10, w);
    });
  }
  ws['!cols'] = widths.map((w) => ({ wch: w }));
}

function setNumberFormat(ws: XLSX.WorkSheet, range: XLSX.Range, format = '0.######'): void {
  for (let r = range.s.r; r <= range.e.r; r += 1) {
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr] as XLSX.CellObject | undefined;
      if (cell && cell.t === 'n') cell.z = format;
    }
  }
}

function applyHeader(ws: XLSX.WorkSheet, columnCount: number): void {
  for (let c = 0; c < columnCount; c += 1) {
    const cell = ws[XLSX.utils.encode_cell({ r: 0, c })] as XLSX.CellObject | undefined;
    if (cell) {
      cell.s = {
        font: { bold: true, color: { rgb: 'FFFFFF' } },
        fill: { fgColor: { rgb: HEADER_FILL }, patternType: 'solid' },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        border: {
          top: { style: 'thin', color: { rgb: 'D9E2F3' } },
          bottom: { style: 'thin', color: { rgb: 'D9E2F3' } },
          left: { style: 'thin', color: { rgb: 'D9E2F3' } },
          right: { style: 'thin', color: { rgb: 'D9E2F3' } },
        },
      };
    }
  }
  ws['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.max(ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).e.r : 0, 0), c: columnCount - 1 },
    }),
  };
  ws['!freeze'] = 'A2';
}

function makeSheet(rows: unknown[][], numberColumns: number[] = []): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  setWidths(ws, rows);
  applyHeader(ws, rows[0]?.length ?? 1);
  if (rows.length > 1 && numberColumns.length > 0) {
    const range = XLSX.utils.decode_range(ws['!ref'] as string);
    for (const c of numberColumns) {
      for (let r = 1; r <= range.e.r; r += 1) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
        if (cell && cell.t === 'n') cell.z = '0.######';
      }
    }
  }
  return ws;
}

function rowForAggregate(row: AggregateRow): unknown[] {
  return [
    row.name,
    row.sauceQty,
    row.marinadeQty,
    row.totalQty,
    row.unit,
    row.category,
    row.category === '包装' ? row.equivalentGrams ?? '' : '',
  ];
}

function rawRows(entries: AnyEntry[]): unknown[][] {
  return entries
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((entry) => [
      entry.date,
      formatTime(entry.createdAt),
      entry.type === 'sauce' ? '复合酱料' : '肉类腌制',
      entry.recipeName,
      entry.meatName ?? '',
      entry.actualWeight,
      entry.factor,
      entry.calculationMode === 'batch-weight'
        ? '实际重量÷标准批次产量'
        : entry.calculationMode === 'multiplier'
          ? '标准配方倍率'
          : '实际肉量÷标准肉量',
      entry.calculationLabel,
      entry.computed.length,
      entry.note ?? '',
      entry.id,
      entry.recipeVersion,
      entry.createdAt,
      entry.updatedAt,
    ]);
}

export function buildDailyWorkbook(date: string, inputEntries: AnyEntry[]): XLSX.WorkBook {
  const entries = inputEntries.filter((entry) => entry.date === date);
  const summary = aggregateEntries(entries);
  const wb = XLSX.utils.book_new();
  wb.Props = {
    Title: `每日物料消耗统计_${date}`,
    Subject: '中央厨房复合酱料及肉类腌制物料消耗统计',
    Author: '中央厨房 BOM 消耗统计系统',
    CreatedDate: new Date(),
  };

  const sheet1: unknown[][] = [
    ['调料名称', '复合酱料消耗', '腌制消耗', '总消耗', '单位', '类别', '包装折算克（参考）'],
    ...summary.map(rowForAggregate),
  ];
  const ws1 = makeSheet(sheet1, [1, 2, 3, 6]);
  XLSX.utils.book_append_sheet(wb, ws1, '当日基础调料总消耗');

  const sheet2Rows: unknown[][] = [
    ['日期', '时间', '酱料名称', '实际调配重量(kg)', 'BOM倍率', '基础调料', '标准用量', '实际消耗', '单位'],
  ];
  const sauceEntries = entries
    .filter((entry) => entry.type === 'sauce')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const entry of sauceEntries) {
    if (entry.computed.length === 0) {
      sheet2Rows.push([
        entry.date,
        formatTime(entry.createdAt),
        entry.recipeName,
        entry.actualWeight,
        entry.factor,
        '（无可计算原料）',
        '',
        '',
        '',
      ]);
      continue;
    }
    for (const line of entry.computed) {
      sheet2Rows.push([
        entry.date,
        formatTime(entry.createdAt),
        entry.recipeName,
        entry.actualWeight,
        entry.factor,
        line.name,
        line.standardAmount ?? '',
        line.quantity ?? '',
        line.unit,
      ]);
    }
  }
  const ws2 = makeSheet(sheet2Rows, [3, 4, 6, 7]);
  XLSX.utils.book_append_sheet(wb, ws2, '复合酱料调配明细');

  const sheet3Rows: unknown[][] = [
    ['日期', '时间', '腌制配方', '肉类', '标准肉量(kg)', '实际肉量(kg)', '腌制料名称', '标准用量', '实际消耗', '单位'],
  ];
  const marinadeEntries = entries
    .filter((entry) => entry.type === 'marinade')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const entry of marinadeEntries) {
    const standardMeat =
      typeof entry.standardWeight === 'number'
        ? entry.standardWeight
        : 'recipeSnapshot' in entry && entry.recipeSnapshot && entry.recipeSnapshot.kind === 'marinade'
          ? entry.recipeSnapshot.standardMeatWeight
          : null;
    if (entry.computed.length === 0) {
      sheet3Rows.push([
        entry.date,
        formatTime(entry.createdAt),
        entry.recipeName,
        entry.meatName ?? '',
        standardMeat ?? '',
        entry.actualWeight,
        '（无可计算腌制料）',
        '',
        '',
        '',
      ]);
      continue;
    }
    for (const line of entry.computed) {
      sheet3Rows.push([
        entry.date,
        formatTime(entry.createdAt),
        entry.recipeName,
        entry.meatName ?? '',
        standardMeat ?? '',
        entry.actualWeight,
        line.name,
        line.standardAmount ?? '',
        line.quantity ?? '',
        line.unit,
      ]);
    }
  }
  const ws3 = makeSheet(sheet3Rows, [4, 5, 7, 8]);
  XLSX.utils.book_append_sheet(wb, ws3, '肉类腌制明细');

  const sheet4Rows: unknown[][] = [
    [
      '日期',
      '时间',
      '类型',
      '配方名称',
      '肉类',
      '实际重量(kg)',
      '倍率',
      '计算方式',
      '计算说明',
      '拆解原料行数',
      '备注',
      '记录ID',
      '配方版本',
      '创建时间',
      '修改时间',
    ],
    ...rawRows(entries),
  ];
  const ws4 = makeSheet(sheet4Rows, [5, 6, 9]);
  XLSX.utils.book_append_sheet(wb, ws4, '原始录入记录');

  const sheet5Rows: unknown[][] = [
    ['项目', '内容'],
    ['导出日期', date],
    ['导出时间', formatDateTime(new Date().toISOString())],
    ['记录数量', entries.length],
    ['复合酱料记录', sauceEntries.length],
    ['肉类腌制记录', marinadeEntries.length],
    ['基础调料种类（按名称+单位）', summary.length],
    ['计算规则：复合酱料', '实际消耗 = 标准用量 × 实际调配重量 ÷ 标准批次产量；批次产量未设置时使用录入时的标准配方倍率。'],
    ['计算规则：肉类腌制', '实际消耗 = 标准用量 × 实际腌制肉量 ÷ 标准肉量。'],
    ['单位规则', '克/g、千克/kg、斤、两、钱按明确换算规则统一折算为克后汇总；包、瓶、罐、盒、支等包装单位保留独立单位，不强行折算。'],
    ['精度说明', '每条记录的计算结果在保存时按 6 位小数列入快照，汇总和导出使用同一份结果，避免四舍五入不一致。'],
    ['历史数据说明', '每条记录保存录入时的完整配方快照；修改配方不会改变历史记录的计算结果。'],
  ];
  const ws5 = makeSheet(sheet5Rows);
  XLSX.utils.book_append_sheet(wb, ws5, '导出说明');

  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (ws) ws['!margins'] = { left: 0.3, right: 0.3, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
  }

  return wb;
}

export function dailyFileName(date: string): string {
  return `每日物料消耗统计_${date}.xlsx`;
}

export function downloadDailyExcel(date: string, entries: AnyEntry[]): void {
  const wb = buildDailyWorkbook(date, entries);
  XLSX.writeFile(wb, dailyFileName(date), { compression: true });
}

export function workbookToArrayBuffer(wb: XLSX.WorkBook): ArrayBuffer {
  const output = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return output as ArrayBuffer;
}

export function previewSummary(date: string, entries: AnyEntry[]): string[] {
  const wb = buildDailyWorkbook(date, entries);
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const ref = ws?.['!ref'];
    const range = ref ? XLSX.utils.decode_range(ref) : null;
    return `${name}: ${range ? range.e.r : 0} 行`;
  });
}

export function formatStandardAmount(amount: number | null, unit: string): string {
  if (amount === null) return `待确认 ${unit}`;
  return `${formatNumber(amount)} ${unit}`;
}

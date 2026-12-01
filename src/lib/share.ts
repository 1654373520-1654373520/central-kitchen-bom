import LZString from 'lz-string';
import type { Entry, ShareEntry, ShareMeta, SharePayload } from '../types';
import { round } from './format';

export const SHARE_PREFIX = '#share=';
export const MAX_SHARE_URL_LENGTH = 12000;
export const WARN_SHARE_URL_LENGTH = 8000;

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function shareChecksum(date: string, records: ShareEntry[]): string {
  return fnv1a(`${date}\n${JSON.stringify(records)}`);
}

export function stripEntry(entry: Entry): ShareEntry {
  const { recipeSnapshot: _recipeSnapshot, ...rest } = entry;
  return rest;
}

export function buildSharePayload(entries: Entry[], date: string): SharePayload {
  const dayEntries = entries
    .filter((entry) => entry.date === date)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const records = dayEntries.map(stripEntry);
  const versions = new Map<string, ShareMeta['recipeVersions'][number]>();
  for (const entry of dayEntries) {
    versions.set(`${entry.recipeId}@${entry.recipeVersion}`, {
      recipeId: entry.recipeId,
      recipeName: entry.recipeName,
      version: entry.recipeVersion,
      sourceFile: entry.recipeSnapshot.sourceFile,
      sourceSheet: entry.recipeSnapshot.sourceSheet,
    });
  }
  const meta: ShareMeta = {
    recordCount: records.length,
    sauceCount: dayEntries.filter((entry) => entry.type === 'sauce').length,
    marinadeCount: dayEntries.filter((entry) => entry.type === 'marinade').length,
    recipeVersions: [...versions.values()],
    totalSauceWeight: round(
      dayEntries.filter((entry) => entry.type === 'sauce').reduce((sum, entry) => sum + entry.actualWeight, 0),
      6,
    ),
    totalMarinadeWeight: round(
      dayEntries.filter((entry) => entry.type === 'marinade').reduce((sum, entry) => sum + entry.actualWeight, 0),
      6,
    ),
  };
  return {
    v: 1,
    app: 'central-kitchen-bom',
    kind: 'snapshot',
    date,
    generatedAt: new Date().toISOString(),
    records,
    meta,
    checksum: shareChecksum(date, records),
  };
}

export function encodeSharePayload(payload: SharePayload): string {
  return LZString.compressToEncodedURIComponent(JSON.stringify(payload));
}

export function decodeSharePayload(encoded: string): SharePayload {
  const json = LZString.decompressFromEncodedURIComponent(encoded);
  if (!json) throw new Error('分享数据无法解压，链接可能被截断或损坏。');
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('分享数据不是有效的 JSON。');
  }
  return validateSharePayload(parsed);
}

export function validateSharePayload(value: unknown): SharePayload {
  if (!value || typeof value !== 'object') throw new Error('分享数据格式无效。');
  const payload = value as Partial<SharePayload>;
  if (payload.app !== 'central-kitchen-bom' || payload.kind !== 'snapshot' || payload.v !== 1) {
    throw new Error('分享数据版本不受支持。');
  }
  if (typeof payload.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(payload.date)) {
    throw new Error('分享数据缺少有效日期。');
  }
  if (!Array.isArray(payload.records)) throw new Error('分享数据缺少记录列表。');
  const records = payload.records as ShareEntry[];
  for (const record of records) {
    if (
      !record ||
      typeof record.id !== 'string' ||
      typeof record.recipeName !== 'string' ||
      !Array.isArray(record.computed) ||
      typeof record.actualWeight !== 'number'
    ) {
      throw new Error('分享数据中的记录格式不完整。');
    }
  }
  const expected = shareChecksum(payload.date, records);
  if (payload.checksum && payload.checksum !== expected) {
    throw new Error('分享数据校验失败，内容可能被修改或截断。');
  }
  const meta = payload.meta as ShareMeta | undefined;
  if (!meta || meta.recordCount !== records.length) {
    throw new Error('分享数据统计信息与记录数量不一致。');
  }
  return {
    ...(payload as SharePayload),
    checksum: expected,
  };
}

export function extractShareCode(hash: string): string | null {
  if (!hash.startsWith(SHARE_PREFIX)) return null;
  return hash.slice(SHARE_PREFIX.length);
}

export function buildShareUrl(payload: SharePayload, baseUrl?: string): string {
  const encoded = encodeSharePayload(payload);
  const base =
    baseUrl ??
    (typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}${window.location.search}`
      : 'https://example.github.io/bom/');
  return `${base}${SHARE_PREFIX}${encoded}`;
}

export function shareLengthInfo(url: string): {
  length: number;
  level: 'ok' | 'warn' | 'too-long';
  message: string;
} {
  if (url.length > MAX_SHARE_URL_LENGTH) {
    return {
      length: url.length,
      level: 'too-long',
      message: `链接长度 ${url.length.toLocaleString('zh-CN')} 字符，超过安全上限 ${MAX_SHARE_URL_LENGTH.toLocaleString('zh-CN')}。为避免微信或浏览器截断，请改用 JSON 文件分享。`,
    };
  }
  if (url.length > WARN_SHARE_URL_LENGTH) {
    return {
      length: url.length,
      level: 'warn',
      message: `链接长度 ${url.length.toLocaleString('zh-CN')} 字符，较长。建议用微信“文件”发送 JSON 备份，或减少单日记录数量。`,
    };
  }
  return {
    length: url.length,
    level: 'ok',
    message: `链接长度 ${url.length.toLocaleString('zh-CN')} 字符，可正常复制。`,
  };
}

export function shareJson(payload: SharePayload): string {
  return JSON.stringify(payload, null, 2);
}

export function isSharePayload(value: unknown): value is SharePayload {
  try {
    validateSharePayload(value);
    return true;
  } catch {
    return false;
  }
}

export function downloadTextFile(filename: string, text: string, mime = 'application/json;charset=utf-8'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

import { describe, expect, it } from 'vitest';
import type { SauceRecipe } from '../types';
import { SEED_SAUCES } from './seed';
import { createEntry } from './bom';
import {
  MAX_SHARE_URL_LENGTH,
  buildSharePayload,
  buildShareUrl,
  decodeSharePayload,
  encodeSharePayload,
  shareChecksum,
  shareLengthInfo,
  validateSharePayload,
} from './share';

function makeEntry(actual = 50) {
  const recipe = structuredClone(SEED_SAUCES.find((item) => item.name === 'A料（节瓜）')!) as SauceRecipe;
  recipe.standardBatchWeight = 100;
  return createEntry(recipe, actual, '2026-12-01');
}

describe('share snapshots', () => {
  it('round-trips a compressed payload and validates the checksum', () => {
    const payload = buildSharePayload([makeEntry()], '2026-12-01');
    expect(payload.kind).toBe('snapshot');
    expect(payload.records).toHaveLength(1);
    expect('recipeSnapshot' in payload.records[0]).toBe(false);
    expect(payload.records[0].standardWeight).toBe(100);
    expect(payload.checksum).toBe(shareChecksum(payload.date, payload.records));
    const encoded = encodeSharePayload(payload);
    const decoded = decodeSharePayload(encoded);
    expect(decoded.date).toBe('2026-12-01');
    expect(decoded.records[0].recipeName).toBe('A料（节瓜）');
    expect(decoded.records[0].computed.length).toBeGreaterThan(0);
  });

  it('rejects tampered records', () => {
    const payload = buildSharePayload([makeEntry()], '2026-12-01');
    payload.records[0].computed[0].quantity = 999999;
    expect(() => validateSharePayload(payload)).toThrow(/校验失败/);
  });

  it('rejects a truncated compressed payload', () => {
    const payload = buildSharePayload([makeEntry()], '2026-12-01');
    const encoded = encodeSharePayload(payload);
    expect(() => decodeSharePayload(encoded.slice(0, Math.max(5, encoded.length - 10)))).toThrow();
  });

  it('builds a URL with the share hash and reports length limits', () => {
    const payload = buildSharePayload([makeEntry()], '2026-12-01');
    const url = buildShareUrl(payload, 'https://user.github.io/bom/');
    expect(url.startsWith('https://user.github.io/bom/#share=')).toBe(true);
    expect(shareLengthInfo(url).level).toBe('ok');
    expect(shareLengthInfo(`x${'a'.repeat(MAX_SHARE_URL_LENGTH)}`).level).toBe('too-long');
  });

  it('keeps packaging units and computed results in the share payload', () => {
    const payload = buildSharePayload([makeEntry()], '2026-12-01');
    const line = payload.records[0].computed.find((item) => item.unit === '包');
    expect(line).toBeTruthy();
    expect(line?.normalizedUnit).toBe('包');
    expect(line?.normalizedQuantity).toBeGreaterThan(0);
  });
});

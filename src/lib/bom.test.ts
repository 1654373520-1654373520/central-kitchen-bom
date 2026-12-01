import { describe, expect, it } from 'vitest';
import type { SauceRecipe } from '../types';
import { aggregateEntries, computeRecipe, createEntry, updateEntry, toGrams, getFactor } from './bom';
import { SEED_MARINADES, SEED_SAUCES } from './seed';

function sauce(overrides: Partial<SauceRecipe> = {}): SauceRecipe {
  const base = structuredClone(SEED_SAUCES.find((recipe) => recipe.name === 'A料（节瓜）')!);
  return { ...base, standardBatchWeight: 100, ...overrides };
}

describe('BOM calculations', () => {
  it('computes sauce consumption from actual weight / standard batch weight', () => {
    const recipe = sauce();
    const result = computeRecipe(recipe, 50);
    expect(result.factor).toBe(0.5);
    const salt = result.lines.find((line) => line.name === '盐');
    expect(salt?.quantity).toBe(300);
    expect(salt?.normalizedQuantity).toBe(300);
    expect(salt?.normalizedUnit).toBe('g');
  });

  it('computes marinade consumption with 150kg against a 75kg standard', () => {
    const recipe = structuredClone(SEED_MARINADES.find((item) => item.name === '排骨')!);
    const result = computeRecipe(recipe, 150);
    expect(result.factor).toBe(2);
    expect(result.lines.find((line) => line.name === '食粉')?.quantity).toBe(1600);
    expect(result.lines.find((line) => line.name === '盐')?.quantity).toBe(400);
    expect(result.lines.find((line) => line.name === '水')?.quantity).toBe(8000);
  });

  it('merges the same ingredient across sauce and marinade', () => {
    const sauceEntry = createEntry(sauce(), 50, '2026-12-01');
    const marinadeEntry = createEntry(
      structuredClone(SEED_MARINADES.find((item) => item.name === '排骨')!),
      150,
      '2026-12-01',
    );
    const rows = aggregateEntries([sauceEntry, marinadeEntry]);
    const salt = rows.find((row) => row.name === '盐' && row.unit === 'g');
    expect(salt).toBeTruthy();
    expect(salt?.sauceQty).toBe(300);
    expect(salt?.marinadeQty).toBe(400);
    expect(salt?.totalQty).toBe(700);
    expect(salt?.sources).toHaveLength(2);
  });

  it('converts g/kg/jin/liang/qian to grams with exact factors', () => {
    expect(toGrams(1, 'kg')).toBe(1000);
    expect(toGrams(1, '斤')).toBe(500);
    expect(toGrams(1, '两')).toBe(50);
    expect(toGrams(1, '钱')).toBe(5);
    expect(toGrams(1, '包')).toBeNull();
  });

  it('keeps weight and package units separate for the same ingredient', () => {
    const recipe = sauce({
      ingredients: [
        { id: 's1', name: '测试盐', amount: 500, unit: 'g', originalText: '500克', originalName: '测试盐', packageSizeGrams: null },
        { id: 's2', name: '测试盐', amount: 2, unit: '瓶', originalText: '2瓶', originalName: '测试盐', packageSizeGrams: 500 },
      ],
    });
    const entry = createEntry(recipe, 100, '2026-12-01');
    const rows = aggregateEntries([entry]);
    expect(rows).toHaveLength(2);
    const gram = rows.find((row) => row.unit === 'g');
    const bottle = rows.find((row) => row.unit === '瓶');
    expect(gram?.totalQty).toBe(500);
    expect(bottle?.totalQty).toBe(2);
    expect(bottle?.equivalentGrams).toBe(1000);
  });

  it('supports the multiplier fallback when batch yield is not configured', () => {
    const recipe = sauce({ standardBatchWeight: null });
    const entry = createEntry(recipe, 25, '2026-12-01', 1.5);
    expect(entry.calculationMode).toBe('multiplier');
    expect(entry.factor).toBe(1.5);
    expect(entry.computed.find((line) => line.name === '盐')?.quantity).toBe(900);
    const factor = getFactor(recipe, 25, 1.5);
    expect(factor.factor).toBe(1.5);
  });

  it('preserves the recipe snapshot even after the live recipe is changed', () => {
    const recipe = sauce();
    const entry = createEntry(recipe, 50, '2026-12-01');
    recipe.standardBatchWeight = 10;
    recipe.ingredients = [];
    expect(entry.recipeSnapshot.kind).toBe('sauce');
    expect((entry.recipeSnapshot as SauceRecipe).standardBatchWeight).toBe(100);
    expect(entry.computed.find((line) => line.name === '盐')?.quantity).toBe(300);
  });

  it('recomputes on edit using the saved snapshot', () => {
    const entry = createEntry(sauce(), 50, '2026-12-01');
    const edited = updateEntry(entry, 25);
    expect(edited.factor).toBe(0.25);
    expect(edited.computed.find((line) => line.name === '盐')?.quantity).toBe(150);
  });

  it('scales a fallback multiplier record when only the weight is edited', () => {
    const recipe = sauce({ standardBatchWeight: null });
    const entry = createEntry(recipe, 50, '2026-12-01', 0.5);
    expect(entry.referenceBatchWeight).toBe(100);
    const edited = updateEntry(entry, 25);
    expect(edited.factor).toBe(0.25);
    expect(edited.computed.find((line) => line.name === '盐')?.quantity).toBe(150);
    const explicit = updateEntry(entry, 25, 1);
    expect(explicit.factor).toBe(1);
    expect(explicit.computed.find((line) => line.name === '盐')?.quantity).toBe(600);
  });

  it('refuses to create an entry for a locked recipe', () => {
    const recipe = sauce({ status: 'blocked' });
    expect(() => createEntry(recipe, 50, '2026-12-01')).toThrow(/锁定/);
  });

  it('updates aggregated totals when a record is edited or deleted', () => {
    const recipe = sauce();
    const first = createEntry(recipe, 50, '2026-12-01');
    const second = createEntry(recipe, 25, '2026-12-01');
    const before = aggregateEntries([first, second]).find((row) => row.name === '盐');
    expect(before?.totalQty).toBe(450);
    const edited = updateEntry(second, 10);
    const after = aggregateEntries([first, edited]).find((row) => row.name === '盐');
    expect(after?.totalQty).toBe(360);
    const deleted = aggregateEntries([first]).find((row) => row.name === '盐');
    expect(deleted?.totalQty).toBe(300);
  });
});

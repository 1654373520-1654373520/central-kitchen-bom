import type {
  AggregateRow,
  ComputedLine,
  DaySummary,
  Entry,
  Ingredient,
  Recipe,
  ShareEntry,
  SourceUse,
} from '../types';
import { formatNumber, normalizeIngredientName, round, shortId } from './format';
import { formatTime } from './date';

export const WEIGHT_FACTORS: Record<string, number> = {
  g: 1,
  kg: 1000,
  斤: 500,
  两: 50,
  钱: 5,
};

export const PACKAGE_UNITS = new Set([
  '包',
  '瓶',
  '罐',
  '盒',
  '支',
  '个',
  '条',
  '块',
  '份',
  '袋',
  '桶',
  '听',
]);

export function isWeightUnit(unit: string): boolean {
  return Object.prototype.hasOwnProperty.call(WEIGHT_FACTORS, unit);
}

export function isPackageUnit(unit: string): boolean {
  return PACKAGE_UNITS.has(unit);
}

export function unitCategory(unit: string): '重量' | '包装' | '其他' {
  if (isWeightUnit(unit)) return '重量';
  if (isPackageUnit(unit)) return '包装';
  return '其他';
}

export function toGrams(amount: number, unit: string): number | null {
  const factor = WEIGHT_FACTORS[unit];
  if (!factor) return null;
  return round(amount * factor, 6);
}

export function normalizeQuantity(amount: number, unit: string): {
  normalizedUnit: string;
  normalizedQuantity: number;
  equivalentGrams: number | null;
} {
  const grams = toGrams(amount, unit);
  if (grams !== null) {
    return { normalizedUnit: 'g', normalizedQuantity: grams, equivalentGrams: grams };
  }
  return { normalizedUnit: unit, normalizedQuantity: round(amount, 6), equivalentGrams: null };
}

export function getFactor(
  recipe: Recipe,
  actualWeight: number,
  multiplier?: number,
): { factor: number; mode: 'batch-weight' | 'multiplier' | 'meat-weight'; label: string } {
  if (recipe.kind === 'marinade') {
    const std = recipe.standardMeatWeight;
    const factor = std > 0 ? actualWeight / std : 0;
    return {
      factor: round(factor, 8),
      mode: 'meat-weight',
      label: `${formatNumber(actualWeight)} kg ÷ ${formatNumber(std)} kg = ${formatNumber(factor)} 倍`,
    };
  }
  if (recipe.standardBatchWeight && recipe.standardBatchWeight > 0) {
    const factor = actualWeight / recipe.standardBatchWeight;
    return {
      factor: round(factor, 8),
      mode: 'batch-weight',
      label: `${formatNumber(actualWeight)} kg ÷ ${formatNumber(recipe.standardBatchWeight)} kg = ${formatNumber(factor)} 倍`,
    };
  }
  const value = multiplier && multiplier > 0 ? multiplier : 1;
  return {
    factor: round(value, 8),
    mode: 'multiplier',
    label: `标准配方 ${formatNumber(value)} 倍（批次产量未设置）`,
  };
}

export function computeLine(
  ingredient: Ingredient,
  factor: number,
  fallbackPackageSize?: Record<string, number>,
): ComputedLine | null {
  const standardAmount = ingredient.amount;
  if (standardAmount === null || !Number.isFinite(standardAmount)) {
    return null;
  }
  const quantity = round(standardAmount * factor, 6);
  const base = normalizeQuantity(quantity, ingredient.unit);
  const packageSize =
    ingredient.packageSizeGrams ??
    (fallbackPackageSize ? fallbackPackageSize[ingredient.id] : undefined) ??
    null;
  const equivalentGrams =
    base.equivalentGrams ??
    (packageSize && isPackageUnit(ingredient.unit) ? round(quantity * packageSize, 6) : null);
  return {
    ingredientId: ingredient.id,
    name: ingredient.name,
    standardAmount,
    unit: ingredient.unit,
    quantity,
    normalizedUnit: base.normalizedUnit,
    normalizedQuantity: base.normalizedQuantity,
    factor,
    originalText: ingredient.originalText,
    packageSizeGrams: packageSize,
    equivalentGrams,
  };
}

export function computeRecipe(
  recipe: Recipe,
  actualWeight: number,
  multiplier?: number,
  fallbackPackageSize?: Record<string, number>,
): { factor: number; label: string; mode: 'batch-weight' | 'multiplier' | 'meat-weight'; lines: ComputedLine[] } {
  const { factor, label, mode } = getFactor(recipe, actualWeight, multiplier);
  const lines = recipe.ingredients
    .map((ingredient) => computeLine(ingredient, factor, fallbackPackageSize))
    .filter((line): line is ComputedLine => line !== null);
  return { factor, label, mode, lines };
}

export function createEntry(
  recipe: Recipe,
  actualWeight: number,
  date: string,
  multiplier?: number,
  note?: string,
): Entry {
  if (recipe.status === 'blocked') {
    throw new Error('该配方已锁定，请管理员核对后再使用');
  }
  if (!Number.isFinite(actualWeight) || actualWeight <= 0) {
    throw new Error('实际重量必须大于 0');
  }
  const result = computeRecipe(recipe, actualWeight, multiplier);
  const now = new Date().toISOString();
  return {
    id: shortId('rec'),
    date,
    type: recipe.kind,
    recipeId: recipe.id,
    recipeName: recipe.name,
    meatName: recipe.kind === 'marinade' ? recipe.meatName : undefined,
    actualWeight: round(actualWeight, 6),
    actualWeightUnit: 'kg',
    standardWeight: recipe.kind === 'sauce' ? recipe.standardBatchWeight : recipe.standardMeatWeight,
    standardWeightUnit: 'kg',
    calculationMode: result.mode,
    multiplier: result.mode === 'multiplier' ? multiplier ?? 1 : undefined,
    referenceBatchWeight: result.mode === 'multiplier' ? round(actualWeight / (result.factor || 1), 8) : undefined,
    factor: result.factor,
    calculationLabel: result.label,
    computed: result.lines,
    recipeVersion: recipe.version,
    recipeSnapshot: JSON.parse(JSON.stringify(recipe)) as Recipe,
    note,
    createdAt: now,
    updatedAt: now,
  };
}

export function updateEntry(
  entry: Entry,
  actualWeight: number,
  multiplier?: number,
  note?: string,
): Entry {
  if (!Number.isFinite(actualWeight) || actualWeight <= 0) {
    throw new Error('实际重量必须大于 0');
  }
  let effectiveMultiplier = multiplier;
  let referenceBatchWeight = entry.referenceBatchWeight;
  if (entry.calculationMode === 'multiplier' && entry.recipeSnapshot.kind === 'sauce') {
    const oldMultiplier = entry.multiplier ?? entry.factor ?? 1;
    const requested = multiplier ?? oldMultiplier;
    const impliedBatch =
      referenceBatchWeight && referenceBatchWeight > 0
        ? referenceBatchWeight
        : round(entry.actualWeight / (entry.factor || oldMultiplier || 1), 8);
    const multiplierChanged = Math.abs(requested - oldMultiplier) > 1e-6;
    if (multiplierChanged) {
      effectiveMultiplier = requested;
      referenceBatchWeight = round(actualWeight / requested, 8);
    } else {
      // Weight edited without touching the multiplier: keep the implied
      // standard batch, so the actual weight really drives the calculation.
      effectiveMultiplier = round(actualWeight / impliedBatch, 8);
      referenceBatchWeight = impliedBatch;
    }
  }
  const result = computeRecipe(entry.recipeSnapshot, actualWeight, effectiveMultiplier);
  return {
    ...entry,
    actualWeight: round(actualWeight, 6),
    calculationMode: result.mode,
    multiplier: result.mode === 'multiplier' ? effectiveMultiplier ?? 1 : undefined,
    referenceBatchWeight: result.mode === 'multiplier' ? referenceBatchWeight : undefined,
    factor: result.factor,
    calculationLabel: result.label,
    computed: result.lines,
    note: note ?? entry.note,
    updatedAt: new Date().toISOString(),
  };
}

function asEntry(value: Entry | ShareEntry): Entry | ShareEntry {
  return value;
}

export function getComputed(entry: Entry | ShareEntry): ComputedLine[] {
  return asEntry(entry).computed ?? [];
}

export function aggregateEntries(entries: Array<Entry | ShareEntry>): AggregateRow[] {
  const map = new Map<
    string,
    {
      name: string;
      unit: string;
      sauceQty: number;
      marinadeQty: number;
      equivalentGrams: number | null;
      sources: SourceUse[];
    }
  >();

  for (const entry of entries) {
    for (const line of getComputed(entry)) {
      if (line.normalizedQuantity === null || !Number.isFinite(line.normalizedQuantity)) continue;
      const displayName = line.name.trim();
      const canonicalName = normalizeIngredientName(displayName);
      const key = `${canonicalName}|${line.normalizedUnit}`;
      const current = map.get(key) ?? {
        name: displayName,
        unit: line.normalizedUnit,
        sauceQty: 0,
        marinadeQty: 0,
        equivalentGrams: line.normalizedUnit === 'g' ? 0 : null,
        sources: [],
      };
      if (entry.type === 'sauce') current.sauceQty += line.normalizedQuantity;
      else current.marinadeQty += line.normalizedQuantity;
      if (line.equivalentGrams !== null) {
        current.equivalentGrams = (current.equivalentGrams ?? 0) + line.equivalentGrams;
      }
      current.sources.push({
        entryId: entry.id,
        type: entry.type,
        recipeName: entry.recipeName,
        quantity: line.normalizedQuantity,
        unit: line.normalizedUnit,
        date: entry.date,
        time: formatTime(entry.createdAt),
      });
      map.set(key, current);
    }
  }

  return [...map.entries()]
    .map(([key, value]) => ({
      key,
      name: value.name,
      unit: value.unit,
      category: unitCategory(value.unit),
      sauceQty: round(value.sauceQty, 6),
      marinadeQty: round(value.marinadeQty, 6),
      totalQty: round(value.sauceQty + value.marinadeQty, 6),
      equivalentGrams: value.equivalentGrams === null ? null : round(value.equivalentGrams, 6),
      sources: value.sources,
    }))
    .sort((a, b) => {
      const byName = a.name.localeCompare(b.name, 'zh-CN');
      if (byName !== 0) return byName;
      return a.unit.localeCompare(b.unit, 'zh-CN');
    });
}

export function summarizeDay(entries: Entry[]): DaySummary {
  const sauceEntries = entries.filter((e) => e.type === 'sauce');
  const marinadeEntries = entries.filter((e) => e.type === 'marinade');
  const rows = aggregateEntries(entries);
  return {
    date: entries[0]?.date ?? '',
    entries,
    sauceEntries,
    marinadeEntries,
    totalSauceWeight: round(sauceEntries.reduce((sum, e) => sum + e.actualWeight, 0), 6),
    totalMarinadeWeight: round(marinadeEntries.reduce((sum, e) => sum + e.actualWeight, 0), 6),
    rows,
    ingredientCount: rows.length,
  };
}

export function summarizeShare(entries: ShareEntry[]): DaySummary {
  return summarizeDay(entries as unknown as Entry[]);
}

export function computedToMap(entry: Entry): Map<string, ComputedLine> {
  return new Map(entry.computed.map((line) => [line.ingredientId, line]));
}

export function filterRows(rows: AggregateRow[], query: string, category: string): AggregateRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (category !== 'all' && row.category !== category) return false;
    if (!q) return true;
    if (row.name.toLowerCase().includes(q)) return true;
    return row.sources.some((source) => source.recipeName.toLowerCase().includes(q));
  });
}

export function canUseRecipe(recipe: Recipe): boolean {
  return recipe.status !== 'blocked';
}

export function recipeStatusLabel(status: Recipe['status']): string {
  if (status === 'ready') return '可用';
  if (status === 'needs-review') return '待核对';
  return '已锁定';
}

const numberFormatter = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 3,
  minimumFractionDigits: 0,
});

const integerFormatter = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 0,
});

export function round(value: number, digits = 6): number {
  if (!Number.isFinite(value)) return 0;
  const p = 10 ** digits;
  return Math.round((value + Number.EPSILON) * p) / p;
}

export function formatNumber(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (digits === 0) return integerFormatter.format(value);
  return new Intl.NumberFormat('zh-CN', {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(value);
}

export function formatQty(value: number | null | undefined, unit: string): string {
  if (value === null || value === undefined) return '待确认';
  return `${formatNumber(value)} ${unit}`;
}

export function formatKg(value: number): string {
  if (value >= 1000) return `${formatNumber(value / 1000, 2)} t`;
  return `${formatNumber(value, 2)} kg`;
}

export function formatGrams(value: number): string {
  if (value >= 1000) {
    return `${formatNumber(value / 1000, 3)} kg`;
  }
  return `${formatNumber(value, 2)} g`;
}

export function formatPercent(value: number): string {
  return `${formatNumber(value * 100, 1)}%`;
}

export function shortId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function normalizeIngredientName(name: string): string {
  return name
    .replace(/\s+/g, '')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .trim();
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

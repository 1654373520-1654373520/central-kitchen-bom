import type { AppState, Entry, Recipe } from '../types';
import { createInitialState } from './seed';
import { computeRecipe } from './bom';

export const STORAGE_KEY = 'central-kitchen-bom:state:v1';

export interface StorageInfo {
  bytes: number;
  recordCount: number;
  recipeCount: number;
  dates: string[];
}

export function isAppState(value: unknown): value is AppState {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (v.schemaVersion !== 1) return false;
  if (!v.recipes || typeof v.recipes !== 'object') return false;
  const recipes = v.recipes as Record<string, unknown>;
  if (!Array.isArray(recipes.sauces) || !Array.isArray(recipes.marinades)) return false;
  if (!Array.isArray(v.entries)) return false;
  return true;
}

function ensureEntryComputed(entry: Entry): Entry {
  if (Array.isArray(entry.computed) && entry.computed.length > 0) return entry;
  if (!entry.recipeSnapshot) return entry;
  try {
    const result = computeRecipe(
      entry.recipeSnapshot,
      entry.actualWeight,
      entry.calculationMode === 'multiplier' ? entry.multiplier : undefined,
    );
    return {
      ...entry,
      factor: result.factor,
      calculationLabel: result.label,
      computed: result.lines,
    };
  } catch {
    return entry;
  }
}

export function normalizeState(state: AppState): AppState {
  return {
    ...state,
    entries: state.entries.map(ensureEntryComputed),
    settings: state.settings ?? {},
  };
}

export function loadState(): AppState {
  if (typeof window === 'undefined') return createInitialState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed: unknown = JSON.parse(raw);
    if (!isAppState(parsed)) {
      console.warn('Ignoring incompatible local state');
      return createInitialState();
    }
    return normalizeState(parsed);
  } catch (error) {
    console.warn('Failed to load local state', error);
    return createInitialState();
  }
}

export function saveState(state: AppState): void {
  if (typeof window === 'undefined') return;
  const normalized = { ...state, updatedAt: new Date().toISOString() };
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
}

export function clearState(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(STORAGE_KEY);
}

export function getStorageInfo(state: AppState): StorageInfo {
  const json = JSON.stringify(state);
  return {
    bytes: new Blob([json]).size,
    recordCount: state.entries.length,
    recipeCount: state.recipes.sauces.length + state.recipes.marinades.length,
    dates: [...new Set(state.entries.map((entry) => entry.date))].sort().reverse(),
  };
}

export function buildBackup(state: AppState): {
  app: 'central-kitchen-bom';
  kind: 'backup';
  exportedAt: string;
  schemaVersion: 1;
  state: AppState;
} {
  return {
    app: 'central-kitchen-bom',
    kind: 'backup',
    exportedAt: new Date().toISOString(),
    schemaVersion: 1,
    state,
  };
}

export function isBackup(value: unknown): value is {
  app: 'central-kitchen-bom';
  kind: 'backup';
  exportedAt: string;
  schemaVersion: 1;
  state: AppState;
} {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    v.app === 'central-kitchen-bom' &&
    v.kind === 'backup' &&
    v.schemaVersion === 1 &&
    isAppState(v.state)
  );
}

export function mergeBackup(local: AppState, imported: AppState, mode: 'replace' | 'merge'): AppState {
  if (mode === 'replace') {
    return normalizeState(imported);
  }
  const existing = new Set(local.entries.map((entry) => entry.id));
  const recipes = {
    sauces: [...local.recipes.sauces],
    marinades: [...local.recipes.marinades],
  };
  const recipeIds = new Set([...recipes.sauces, ...recipes.marinades].map((recipe) => recipe.id));
  for (const recipe of [...imported.recipes.sauces, ...imported.recipes.marinades] as Recipe[]) {
    if (!recipeIds.has(recipe.id)) {
      if (recipe.kind === 'sauce') recipes.sauces.push(recipe);
      else recipes.marinades.push(recipe);
      recipeIds.add(recipe.id);
    }
  }
  return normalizeState({
    ...local,
    recipes,
    entries: [...local.entries, ...imported.entries.filter((entry) => !existing.has(entry.id))],
    settings: { ...local.settings, ...imported.settings },
  });
}

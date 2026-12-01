import seedJson from '../data/seed.json';
import type { AppState, MarinadeRecipe, Recipe, SauceRecipe } from '../types';

interface RawSeed {
  schemaVersion: number;
  generatedAt: string;
  sauces: unknown[];
  marinades: unknown[];
}

const seed = seedJson as unknown as RawSeed;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export const SEED_SAUCES: SauceRecipe[] = clone(seed.sauces) as SauceRecipe[];
export const SEED_MARINADES: MarinadeRecipe[] = clone(seed.marinades) as MarinadeRecipe[];
export const SEED_GENERATED_AT = seed.generatedAt;

export const ALL_SEED_RECIPES: Recipe[] = [...SEED_SAUCES, ...SEED_MARINADES];

export function createInitialState(): AppState {
  return {
    schemaVersion: 1,
    recipes: {
      sauces: clone(SEED_SAUCES),
      marinades: clone(SEED_MARINADES),
    },
    entries: [],
    settings: {},
    updatedAt: new Date().toISOString(),
  };
}

export function getSeedRecipeById(id: string): Recipe | undefined {
  return ALL_SEED_RECIPES.find((recipe) => recipe.id === id);
}

export function nextRecipeId(kind: 'sauce' | 'marinade', existingIds: string[]): string {
  const prefix = kind === 'sauce' ? 'sauce-custom' : 'marinade-custom';
  let n = 1;
  while (existingIds.includes(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

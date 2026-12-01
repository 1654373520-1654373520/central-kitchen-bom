export type RecipeKind = 'sauce' | 'marinade';
export type RecipeStatus = 'ready' | 'needs-review' | 'blocked';

export interface Ingredient {
  id: string;
  name: string;
  amount: number | null;
  unit: string;
  originalText: string;
  originalName: string;
  packageSizeGrams: number | null;
  note?: string;
}

interface RecipeBase {
  id: string;
  kind: RecipeKind;
  name: string;
  sourceLabel: string;
  sourceFile: string;
  sourceSheet: string;
  sourceRange: string;
  ingredients: Ingredient[];
  status: RecipeStatus;
  issues: string[];
  notes: string[];
  legacy: boolean;
  version: number;
  updatedAt: string;
  duplicateGroup?: string;
}

export interface SauceRecipe extends RecipeBase {
  kind: 'sauce';
  code?: string;
  dish?: string;
  standardBatchWeight: number | null;
  batchWeightUnit: 'kg';
  batchWeightSource?: 'source' | 'admin' | 'unset';
}

export interface MarinadeRecipe extends RecipeBase {
  kind: 'marinade';
  meatName: string;
  standardMeatWeight: number;
  meatWeightUnit: 'kg';
}

export type Recipe = SauceRecipe | MarinadeRecipe;

export type CalculationMode = 'batch-weight' | 'multiplier' | 'meat-weight';

export interface ComputedLine {
  ingredientId: string;
  name: string;
  standardAmount: number | null;
  unit: string;
  quantity: number | null;
  normalizedUnit: string;
  normalizedQuantity: number | null;
  factor: number;
  originalText: string;
  packageSizeGrams: number | null;
  equivalentGrams: number | null;
}

export interface Entry {
  id: string;
  date: string; // YYYY-MM-DD (local)
  type: RecipeKind;
  recipeId: string;
  recipeName: string;
  meatName?: string;
  actualWeight: number; // kg
  actualWeightUnit: 'kg';
  standardWeight?: number | null;
  standardWeightUnit?: 'kg';
  calculationMode: CalculationMode;
  multiplier?: number;
  factor: number;
  calculationLabel: string;
  /** Only for sauce entries recorded with the multiplier fallback. */
  referenceBatchWeight?: number;
  computed: ComputedLine[];
  recipeVersion: number;
  recipeSnapshot: Recipe;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShareEntry extends Omit<Entry, 'recipeSnapshot'> {}

export interface ShareMeta {
  recordCount: number;
  sauceCount: number;
  marinadeCount: number;
  recipeVersions: Array<{
    recipeId: string;
    recipeName: string;
    version: number;
    sourceFile: string;
    sourceSheet: string;
  }>;
  totalSauceWeight: number;
  totalMarinadeWeight: number;
}

export interface SharePayload {
  v: 1;
  app: 'central-kitchen-bom';
  kind: 'snapshot';
  date: string;
  generatedAt: string;
  records: ShareEntry[];
  meta: ShareMeta;
  checksum: string;
}

export interface AppSettings {
  lastBackupAt?: string;
  lastShareAt?: string;
  /** Optional admin-defined aliases: source name -> canonical display name. */
  ingredientAliases?: Record<string, string>;
}

export interface AppState {
  schemaVersion: 1;
  recipes: {
    sauces: SauceRecipe[];
    marinades: MarinadeRecipe[];
  };
  entries: Entry[];
  settings: AppSettings;
  updatedAt: string;
}

export interface SourceUse {
  entryId: string;
  type: RecipeKind;
  recipeName: string;
  quantity: number;
  unit: string;
  date: string;
  time: string;
}

export interface AggregateRow {
  key: string;
  name: string;
  unit: string;
  category: '重量' | '包装' | '其他';
  sauceQty: number;
  marinadeQty: number;
  totalQty: number;
  equivalentGrams: number | null;
  sources: SourceUse[];
}

export interface DaySummary {
  date: string;
  entries: Entry[];
  sauceEntries: Entry[];
  marinadeEntries: Entry[];
  totalSauceWeight: number;
  totalMarinadeWeight: number;
  rows: AggregateRow[];
  ingredientCount: number;
}

export type ToastType = 'success' | 'error' | 'info' | 'warning';
export interface ToastMessage {
  id: number;
  type: ToastType;
  text: string;
}

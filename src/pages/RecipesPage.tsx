import { useMemo, useState } from 'react';
import type { AppState, Ingredient, MarinadeRecipe, Recipe, RecipeStatus, SauceRecipe, ToastType } from '../types';
import { recipeStatusLabel } from '../lib/bom';
import { formatDateTime } from '../lib/date';
import { formatNumber, shortId } from '../lib/format';
import { nextRecipeId } from '../lib/seed';
import { Icon } from '../components/Icon';
import { ConfirmDialog, Modal } from '../components/Modal';
import { Badge, EmptyState, SearchBox, StatusBadge } from '../components/UI';

interface RecipesPageProps {
  state: AppState;
  onSave: (recipe: Recipe) => void;
  onDelete: (recipe: Recipe) => void;
  notify: (type: ToastType, text: string) => void;
}

const UNITS = ['g', 'kg', '斤', '两', '钱', '包', '瓶', '罐', '盒', '支', '个', '条', '块', '份'];
const PACKAGE_UNITS = new Set(['包', '瓶', '罐', '盒', '支', '个', '条', '块', '份']);

const STATUS_OPTIONS: Array<{ value: RecipeStatus; label: string }> = [
  { value: 'ready', label: '可用' },
  { value: 'needs-review', label: '待核对（可录入，显示提示）' },
  { value: 'blocked', label: '锁定（禁止录入）' },
];

function makeNewRecipe(kind: 'sauce' | 'marinade', ids: string[]): Recipe {
  const id = nextRecipeId(kind, ids);
  const base = {
    id,
    name: kind === 'sauce' ? '新酱料' : '新腌制配方',
    sourceLabel: '管理员手工新增',
    sourceFile: '本机新增',
    sourceSheet: '手工维护',
    sourceRange: '—',
    ingredients: [],
    status: 'needs-review' as RecipeStatus,
    issues: ['新建配方，请核对名称、标准量和原料后再启用。'],
    notes: [],
    legacy: false,
    version: 1,
    updatedAt: new Date().toISOString(),
  };
  if (kind === 'sauce') {
    return {
      ...base,
      kind: 'sauce',
      code: '',
      dish: '',
      standardBatchWeight: null,
      batchWeightUnit: 'kg',
      batchWeightSource: 'admin',
    } satisfies SauceRecipe;
  }
  return {
    ...base,
    kind: 'marinade',
    meatName: '',
    standardMeatWeight: 0,
    meatWeightUnit: 'kg',
  } satisfies MarinadeRecipe;
}

export function RecipesPage({ state, onSave, onDelete, notify }: RecipesPageProps) {
  const [kind, setKind] = useState<'sauce' | 'marinade'>('sauce');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | RecipeStatus>('all');
  const [editing, setEditing] = useState<Recipe | null>(null);
  const [deleting, setDeleting] = useState<Recipe | null>(null);

  const all = useMemo(
    () => (kind === 'sauce' ? state.recipes.sauces : state.recipes.marinades) as Recipe[],
    [kind, state.recipes],
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((recipe) => {
      if (status !== 'all' && recipe.status !== status) return false;
      if (!q) return true;
      return (
        recipe.name.toLowerCase().includes(q) ||
        recipe.sourceSheet.toLowerCase().includes(q) ||
        (recipe.kind === 'marinade' && recipe.meatName.toLowerCase().includes(q))
      );
    });
  }, [all, query, status]);

  const statusCount = {
    ready: all.filter((recipe) => recipe.status === 'ready').length,
    review: all.filter((recipe) => recipe.status === 'needs-review').length,
    blocked: all.filter((recipe) => recipe.status === 'blocked').length,
  };

  const add = () => {
    const ids = [...state.recipes.sauces, ...state.recipes.marinades].map((recipe) => recipe.id);
    setEditing(makeNewRecipe(kind, ids));
  };

  const reviewUrl = `${import.meta.env.BASE_URL}recipe-review.xlsx`;

  return (
    <div className="page recipes-page">
      <section className="page-heading">
        <div>
          <div className="eyebrow"><Icon name="book" size={14} /> 配方 BOM 管理端</div>
          <h1>配方与 BOM 维护</h1>
          <p className="page-subtitle">维护酱料批次产量、腌制标准肉量、基础调料和包装换算；修改配方不会影响历史记录。</p>
        </div>
        <div className="heading-actions">
          <a className="btn btn-outline" href={reviewUrl} download="配方核对清单.xlsx">
            <Icon name="download" size={18} /> 配方核对清单
          </a>
          <button type="button" className="btn btn-primary" onClick={add}>
            <Icon name="plus" size={18} /> 新增{kind === 'sauce' ? '酱料' : '腌制配方'}
          </button>
        </div>
      </section>

      <section className="recipe-admin-summary">
        <div className="mini-stat"><span>复合酱料</span><strong>{state.recipes.sauces.length}</strong><small>个配方</small></div>
        <div className="mini-stat"><span>肉类腌制</span><strong>{state.recipes.marinades.length}</strong><small>个配方</small></div>
        <div className="mini-stat amber"><span>待核对</span><strong>{statusCount.review}</strong><small>个</small></div>
        <div className="mini-stat red"><span>已锁定</span><strong>{statusCount.blocked}</strong><small>个</small></div>
      </section>

      <section className="panel recipes-panel">
        <div className="recipes-tabs">
          <button
            type="button"
            className={kind === 'sauce' ? 'active' : ''}
            onClick={() => { setKind('sauce'); setQuery(''); setStatus('all'); }}
          >
            <Icon name="flask" size={18} /> 复合酱料 <Badge tone="blue">{state.recipes.sauces.length}</Badge>
          </button>
          <button
            type="button"
            className={kind === 'marinade' ? 'active' : ''}
            onClick={() => { setKind('marinade'); setQuery(''); setStatus('all'); }}
          >
            <Icon name="meat" size={18} /> 肉类腌制 <Badge tone="purple">{state.recipes.marinades.length}</Badge>
          </button>
        </div>

        <div className="admin-toolbar">
          <SearchBox value={query} onChange={setQuery} placeholder="搜索配方名称、肉类或来源工作表" />
          <div className="filter-group">
            <label className="select-field">
              <span>状态</span>
              <select value={status} onChange={(event) => setStatus(event.target.value as 'all' | RecipeStatus)}>
                <option value="all">全部状态</option>
                <option value="ready">可用</option>
                <option value="needs-review">待核对</option>
                <option value="blocked">已锁定</option>
              </select>
            </label>
            <span className="muted small">{filtered.length} / {all.length}</span>
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState icon="book" title="没有匹配的配方" description="调整搜索或状态筛选，也可以新增配方。" />
        ) : (
          <div className="table-wrap">
            <table className="data-table admin-table">
              <thead>
                <tr>
                  <th>配方名称</th>
                  <th>标准量</th>
                  <th>原料 / 腌制料</th>
                  <th>状态</th>
                  <th>来源</th>
                  <th>最后修改</th>
                  <th className="num">操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((recipe) => (
                  <tr key={recipe.id}>
                    <td>
                      <div className="admin-recipe-name">
                        <span className={`recipe-symbol ${recipe.kind}`}>
                          <Icon name={recipe.kind === 'sauce' ? 'flask' : 'meat'} size={16} />
                        </span>
                        <div>
                          <strong>{recipe.name}</strong>
                          {recipe.kind === 'marinade' && recipe.meatName ? <small>肉类：{recipe.meatName}</small> : null}
                          {recipe.duplicateGroup ? <small className="warn-text">同名配方，已分开保存</small> : null}
                        </div>
                      </div>
                    </td>
                    <td>
                      {recipe.kind === 'sauce' ? (
                        recipe.standardBatchWeight ? (
                          <span>{formatNumber(recipe.standardBatchWeight)} kg <small className="block-muted">批次产量</small></span>
                        ) : (
                          <Badge tone="amber">批次产量未设置</Badge>
                        )
                      ) : (
                        <span>{formatNumber(recipe.standardMeatWeight)} kg <small className="block-muted">标准肉量</small></span>
                      )}
                    </td>
                    <td>{recipe.ingredients.length} 项</td>
                    <td><StatusBadge status={recipe.status} /></td>
                    <td>
                      <span className="source-cell" title={`${recipe.sourceFile} / ${recipe.sourceSheet}`}>
                        {recipe.sourceSheet}
                        <small>{recipe.sourceFile}</small>
                      </span>
                    </td>
                    <td><span className="muted small">{formatDateTime(recipe.updatedAt)}</span></td>
                    <td>
                      <div className="row-actions">
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(recipe)}>
                          <Icon name="edit" size={16} /> 编辑
                        </button>
                        <button type="button" className="icon-btn danger" onClick={() => setDeleting(recipe)} aria-label="删除配方" title="删除配方">
                          <Icon name="trash" size={17} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="admin-note panel">
        <Icon name="alert" size={20} />
        <div>
          <strong>配方改动规则</strong>
          <p>
            修改配方会增加版本号；已录入的记录保存的是当时的配方快照，统计和 Excel 不会因为后来改配方而变化。
            酱料标准批次产量必须由管理员确认，系统不会用“原料总重”自动代替成品产量。
          </p>
        </div>
      </div>

      {editing ? (
        <RecipeEditorModal
          recipe={editing}
          isNew={!all.some((recipe) => recipe.id === editing.id)}
          onClose={() => setEditing(null)}
          onSave={(recipe) => {
            onSave(recipe);
            setEditing(null);
            notify('success', `配方已保存：${recipe.name}（v${recipe.version}）`);
          }}
          notify={notify}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="删除配方？"
        confirmText="确认删除"
        danger
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) {
            onDelete(deleting);
            notify('success', `已删除配方：${deleting.name}`);
          }
          setDeleting(null);
        }}
      >
        <p>
          将删除 <strong>{deleting?.name}</strong>。历史记录中的配方快照仍会保留，统计不会变化。
          删除后无法恢复，建议先在「数据与备份」导出完整备份。
        </p>
      </ConfirmDialog>
    </div>
  );
}

function RecipeEditorModal({
  recipe,
  isNew,
  onClose,
  onSave,
  notify,
}: {
  recipe: Recipe;
  isNew: boolean;
  onClose: () => void;
  onSave: (recipe: Recipe) => void;
  notify: (type: ToastType, text: string) => void;
}) {
  const [draft, setDraft] = useState<Recipe>(() => JSON.parse(JSON.stringify(recipe)) as Recipe);
  const [batchWeight, setBatchWeight] = useState(
    draft.kind === 'sauce' && draft.standardBatchWeight !== null ? String(draft.standardBatchWeight) : '',
  );
  const [meatWeight, setMeatWeight] = useState(
    draft.kind === 'marinade' ? String(draft.standardMeatWeight || '') : '',
  );

  const update = (patch: Partial<Recipe>) => setDraft((current) => ({ ...current, ...patch }) as Recipe);

  const updateIngredient = (id: string, patch: Partial<Ingredient>) => {
    setDraft((current) => ({
      ...current,
      ingredients: current.ingredients.map((ingredient) =>
        ingredient.id === id ? { ...ingredient, ...patch } : ingredient,
      ),
    }));
  };

  const addIngredient = () => {
    const ingredient: Ingredient = {
      id: shortId('ing'),
      name: '',
      amount: null,
      unit: 'g',
      originalText: '',
      originalName: '',
      packageSizeGrams: null,
      note: '',
    };
    setDraft((current) => ({ ...current, ingredients: [...current.ingredients, ingredient] }));
  };

  const removeIngredient = (id: string) => {
    setDraft((current) => ({ ...current, ingredients: current.ingredients.filter((ingredient) => ingredient.id !== id) }));
  };

  const save = () => {
    const name = draft.name.trim();
    if (!name) {
      notify('warning', '请填写配方名称');
      return;
    }
    const ingredients = draft.ingredients
      .filter((ingredient) => ingredient.name.trim() || ingredient.amount !== null)
      .map((ingredient) => ({
        ...ingredient,
        name: ingredient.name.trim(),
        originalName: ingredient.originalName || ingredient.name.trim(),
        originalText: ingredient.originalText || (ingredient.amount !== null ? `${ingredient.amount}${ingredient.unit}` : '待确认'),
        packageSizeGrams:
          ingredient.packageSizeGrams !== null && Number.isFinite(ingredient.packageSizeGrams)
            ? ingredient.packageSizeGrams
            : null,
      }));
    if (ingredients.some((ingredient) => !ingredient.name)) {
      notify('warning', '有原料没有填写名称，请补充或删除该行');
      return;
    }
    if (ingredients.length === 0) {
      notify('warning', '至少保留一项原料 / 腌制料');
      return;
    }

    const next: Recipe = {
      ...draft,
      name,
      ingredients,
      version: isNew ? 1 : draft.version + 1,
      updatedAt: new Date().toISOString(),
    };

    if (next.kind === 'sauce') {
      const parsed = batchWeight.trim() ? Number(batchWeight) : null;
      if (parsed !== null && (!Number.isFinite(parsed) || parsed <= 0)) {
        notify('warning', '标准批次产量必须为空或大于 0 的数字');
        return;
      }
      next.standardBatchWeight = parsed;
      next.batchWeightSource = parsed !== null ? 'admin' : 'unset';
      next.code = (next.code || '').trim();
      next.dish = (next.dish || '').trim();
    } else {
      const parsed = Number(meatWeight);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        notify('warning', '标准肉量必须大于 0');
        return;
      }
      next.meatName = (next.meatName || '').trim();
      if (!next.meatName) {
        notify('warning', '请填写对应肉类');
        return;
      }
      next.standardMeatWeight = parsed;
    }

    if (next.status === 'ready' && next.ingredients.some((ingredient) => ingredient.amount === null)) {
      notify('error', '仍有原料数量待确认，不能直接设为「可用」。请补充数量，或保持「待核对 / 锁定」。');
      return;
    }
    onSave(next);
  };

  return (
    <Modal
      open
      title={isNew ? `新增${draft.kind === 'sauce' ? '复合酱料' : '肉类腌制配方'}` : `编辑配方 · ${recipe.name}`}
      subtitle={`来源：${recipe.sourceFile} / ${recipe.sourceSheet} · ${isNew ? '新建配方' : `当前 v${recipe.version}`}`}
      onClose={onClose}
      size="xl"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>取消</button>
          <button type="button" className="btn btn-primary" onClick={save}>
            <Icon name="save" size={18} /> 保存配方
          </button>
        </>
      }
    >
      <div className="editor-grid">
        <label className="field span-2">
          <span>配方名称 <em>*</em></span>
          <input value={draft.name} onChange={(event) => update({ name: event.target.value })} placeholder="例如：红烧肉酱 / 蒜香排骨" />
        </label>

        {draft.kind === 'sauce' ? (
          <>
            <label className="field">
              <span>酱料编号（可选）</span>
              <input value={draft.code || ''} onChange={(event) => update({ code: event.target.value })} placeholder="例如 Q" />
            </label>
            <label className="field">
              <span>对应菜品（可选）</span>
              <input value={draft.dish || ''} onChange={(event) => update({ dish: event.target.value })} placeholder="例如 红烧肉" />
            </label>
            <label className="field span-2">
              <span>标准批次产量（kg）</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={batchWeight}
                onChange={(event) => setBatchWeight(event.target.value)}
                placeholder="留空则录入时按标准配方倍率"
              />
              <small className="field-help">
                源表未提供酱料成品产量。必须由管理员根据实际生产确认，不能直接用原料总重代替。
                留空时工人按“标准配方倍率”录入，统计仍然准确。
              </small>
            </label>
          </>
        ) : (
          <>
            <label className="field">
              <span>对应肉类 <em>*</em></span>
              <input value={draft.meatName} onChange={(event) => update({ meatName: event.target.value })} placeholder="例如 排骨 / 鸡翅根" />
            </label>
            <label className="field">
              <span>标准肉量（kg）<em>*</em></span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={meatWeight}
                onChange={(event) => setMeatWeight(event.target.value)}
                placeholder="例如 75"
              />
            </label>
          </>
        )}

        <label className="field span-2">
          <span>状态</span>
          <select value={draft.status} onChange={(event) => update({ status: event.target.value as RecipeStatus })}>
            {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
      </div>

      {draft.issues.length > 0 ? (
        <div className="alert alert-warning">
          <Icon name="alert" size={19} />
          <div>
            <strong>源表核对提示（保留）</strong>
            <ul>{draft.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
          </div>
        </div>
      ) : null}

      <div className="ingredient-editor">
        <div className="ingredient-editor-head">
          <div>
            <h3>{draft.kind === 'sauce' ? '基础调料 BOM' : '腌制料 BOM'}</h3>
            <p>数值保留原始单位；包装单位可单独设置每包装克数，但统计仍按包装单位分列。</p>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={addIngredient}>
            <Icon name="plus" size={16} /> 添加一行
          </button>
        </div>

        {draft.ingredients.length === 0 ? (
          <EmptyState icon="database" title="还没有原料" description="点击「添加一行」录入基础调料或腌制料。" />
        ) : (
          <div className="ingredient-editor-list">
            {draft.ingredients.map((ingredient, index) => (
              <div className="ingredient-edit-row" key={ingredient.id}>
                <span className="ingredient-index">{index + 1}</span>
                <label className="field">
                  <span>名称</span>
                  <input
                    value={ingredient.name}
                    onChange={(event) => updateIngredient(ingredient.id, {
                      name: event.target.value,
                      originalName: ingredient.originalName || event.target.value,
                    })}
                    placeholder="调料名称"
                  />
                </label>
                <label className="field amount-field">
                  <span>标准用量</span>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={ingredient.amount ?? ''}
                    onChange={(event) => updateIngredient(ingredient.id, {
                      amount: event.target.value === '' ? null : Number(event.target.value),
                    })}
                    placeholder="留空=待确认"
                  />
                </label>
                <label className="field unit-field">
                  <span>单位</span>
                  <select
                    value={ingredient.unit}
                    onChange={(event) => updateIngredient(ingredient.id, {
                      unit: event.target.value,
                      packageSizeGrams: PACKAGE_UNITS.has(event.target.value) ? ingredient.packageSizeGrams : null,
                    })}
                  >
                    {UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                  </select>
                </label>
                {PACKAGE_UNITS.has(ingredient.unit) ? (
                  <label className="field package-field">
                    <span>每包装克数</span>
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={ingredient.packageSizeGrams ?? ''}
                      onChange={(event) => updateIngredient(ingredient.id, {
                        packageSizeGrams: event.target.value === '' ? null : Number(event.target.value),
                      })}
                      placeholder="可选"
                    />
                  </label>
                ) : <div className="package-placeholder" />}
                <button type="button" className="icon-btn danger ingredient-delete" onClick={() => removeIngredient(ingredient.id)} aria-label="删除这一行">
                  <Icon name="trash" size={17} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <label className="field">
        <span>管理员备注</span>
        <textarea
          rows={3}
          value={draft.notes.join('\n')}
          onChange={(event) => update({ notes: event.target.value.split('\n').filter(Boolean) })}
          placeholder="记录核对依据、批次说明等"
        />
      </label>

      {draft.kind === 'sauce' && !batchWeight.trim() ? (
        <div className="alert alert-info">
          <Icon name="info" size={19} />
          <div>
            <strong>该酱料暂按“标准配方倍率”录入</strong>
            <p>录入端会要求工人选择本次是标准配方的几倍（如 0.5×、1×、2×）。这比把原料总重当成成品产量更可靠。</p>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

import { useEffect, useMemo, useState } from 'react';
import type { AppState, Entry, Recipe } from '../types';
import { computeRecipe, canUseRecipe, recipeStatusLabel } from '../lib/bom';
import { formatNumber, formatQty } from '../lib/format';
import { formatDateCN, formatTime } from '../lib/date';
import { Icon } from '../components/Icon';
import { Modal, ConfirmDialog } from '../components/Modal';
import { Badge, EmptyState, SearchBox, StatusBadge } from '../components/UI';

interface EntryPageProps {
  state: AppState;
  today: string;
  onAddEntry: (recipe: Recipe, weight: number, multiplier?: number, note?: string) => void;
  onUpdateEntry: (entry: Entry, weight: number, multiplier?: number, note?: string) => void;
  onDeleteEntry: (entry: Entry) => void;
  notify: (type: 'success' | 'error' | 'info' | 'warning', text: string) => void;
}

function standardLabel(recipe: Recipe): string {
  if (recipe.kind === 'sauce') {
    return recipe.standardBatchWeight
      ? `批次产量 ${formatNumber(recipe.standardBatchWeight)} kg`
      : '批次产量未设置 · 按倍率录入';
  }
  return `标准肉量 ${formatNumber(recipe.standardMeatWeight)} kg`;
}

function standardSubLabel(recipe: Recipe): string {
  if (recipe.kind === 'sauce') return `${recipe.ingredients.length} 种基础调料`;
  return `${recipe.meatName} · ${recipe.ingredients.length} 种腌制料`;
}

export function EntryPage({
  state,
  today,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
  notify,
}: EntryPageProps) {
  const [kind, setKind] = useState<'sauce' | 'marinade'>('sauce');
  const [query, setQuery] = useState('');
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [detailEntry, setDetailEntry] = useState<Entry | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<Entry | null>(null);

  const recipes = kind === 'sauce' ? state.recipes.sauces : state.recipes.marinades;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recipes.filter((recipe) => {
      if (!q) return true;
      return (
        recipe.name.toLowerCase().includes(q) ||
        (recipe.kind === 'marinade' && recipe.meatName.toLowerCase().includes(q)) ||
        recipe.sourceSheet.toLowerCase().includes(q)
      );
    });
  }, [recipes, query]);

  const todayEntries = useMemo(
    () =>
      state.entries
        .filter((entry) => entry.date === today)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [state.entries, today],
  );
  const sauceToday = todayEntries.filter((entry) => entry.type === 'sauce');
  const marinadeToday = todayEntries.filter((entry) => entry.type === 'marinade');
  const sauceWeight = sauceToday.reduce((sum, entry) => sum + entry.actualWeight, 0);
  const marinadeWeight = marinadeToday.reduce((sum, entry) => sum + entry.actualWeight, 0);

  useEffect(() => {
    setQuery('');
  }, [kind]);

  const handleDelete = () => {
    if (!deletingEntry) return;
    const name = deletingEntry.recipeName;
    onDeleteEntry(deletingEntry);
    if (detailEntry?.id === deletingEntry.id) setDetailEntry(null);
    setDeletingEntry(null);
    notify('success', `已删除记录：${name}`);
  };

  return (
    <div className="page entry-page">
      <section className="page-heading entry-heading">
        <div>
          <div className="eyebrow">
            <span className="live-dot" />
            车间数据录入端
          </div>
          <h1>今日物料登记</h1>
          <p className="page-subtitle">{formatDateCN(today)} · 点击配方 → 输入实际重量 → 添加记录</p>
        </div>
        <div className="today-summary">
          <div>
            <span>今日已登记</span>
            <strong>{todayEntries.length}<small>条</small></strong>
          </div>
          <div>
            <span>酱料调配</span>
            <strong>{formatNumber(sauceWeight, 2)}<small>kg</small></strong>
          </div>
          <div>
            <span>腌制肉量</span>
            <strong>{formatNumber(marinadeWeight, 2)}<small>kg</small></strong>
          </div>
        </div>
      </section>

      <section className="entry-workspace">
        <div className="entry-picker panel">
          <div className="entry-tabs" role="tablist" aria-label="选择录入类型">
            <button
              type="button"
              role="tab"
              aria-selected={kind === 'sauce'}
              className={`entry-tab ${kind === 'sauce' ? 'active' : ''}`}
              onClick={() => setKind('sauce')}
            >
              <span className="entry-tab-icon sauce">
                <Icon name="flask" size={24} />
              </span>
              <span>
                <strong>复合酱料调配</strong>
                <small>选择酱料 · 填写实际调配重量</small>
              </span>
              <Badge tone="blue">{state.recipes.sauces.length}</Badge>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={kind === 'marinade'}
              className={`entry-tab ${kind === 'marinade' ? 'active' : ''}`}
              onClick={() => setKind('marinade')}
            >
              <span className="entry-tab-icon meat">
                <Icon name="meat" size={24} />
              </span>
              <span>
                <strong>肉类腌制</strong>
                <small>选择配方 · 填写实际腌制肉量</small>
              </span>
              <Badge tone="purple">{state.recipes.marinades.length}</Badge>
            </button>
          </div>

          <div className="picker-toolbar">
            <SearchBox
              value={query}
              onChange={setQuery}
              placeholder={kind === 'sauce' ? '搜索酱料名称或编号' : '搜索腌制配方或肉类'}
            />
            <span className="muted small">{filtered.length} 个配方</span>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon="search"
              title="没有找到配方"
              description="换个关键词，或到「配方管理」新增配方。"
            />
          ) : (
            <div className="recipe-grid">
              {filtered.map((recipe) => {
                const blocked = recipe.status === 'blocked';
                return (
                  <button
                    type="button"
                    key={recipe.id}
                    className={`recipe-card ${blocked ? 'is-blocked' : ''}`}
                    onClick={() => setSelectedRecipe(recipe)}
                  >
                    <span className="recipe-card-top">
                      <span className={`recipe-symbol ${recipe.kind}`}>
                        <Icon name={recipe.kind === 'sauce' ? 'flask' : 'meat'} size={19} />
                      </span>
                      <StatusBadge status={recipe.status} />
                    </span>
                    <strong className="recipe-name">{recipe.name}</strong>
                    <span className="recipe-standard">{standardLabel(recipe)}</span>
                    <span className="recipe-meta">{standardSubLabel(recipe)}</span>
                    {recipe.sourceFile ? (
                      <span className="recipe-source" title={`${recipe.sourceFile} / ${recipe.sourceSheet}`}>
                        {recipe.sourceFile} · {recipe.sourceSheet}
                      </span>
                    ) : null}
                    <span className="recipe-action">
                      {blocked ? '查看锁定原因' : '开始登记'}
                      <Icon name="right" size={16} />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <aside className="entry-side">
          <div className="panel today-panel">
            <div className="panel-head compact">
              <div>
                <h2>今日记录</h2>
                <p>刷新或断电后仍会保留</p>
              </div>
              <Badge tone="neutral">{todayEntries.length} 条</Badge>
            </div>
            {todayEntries.length === 0 ? (
              <EmptyState
                icon="clock"
                title="还没有登记"
                description="从左侧选择酱料或腌制配方，添加第一条记录。"
              />
            ) : (
              <div className="record-list">
                {todayEntries.map((entry) => (
                  <div className="record-row" key={entry.id}>
                    <div className="record-time">{formatTime(entry.createdAt)}</div>
                    <div className="record-main">
                      <div className="record-title">
                        <Badge tone={entry.type === 'sauce' ? 'blue' : 'purple'}>
                          {entry.type === 'sauce' ? '酱料' : '腌制'}
                        </Badge>
                        <strong>{entry.recipeName}</strong>
                      </div>
                      <div className="record-sub">
                        <span>{formatNumber(entry.actualWeight, 2)} kg</span>
                        <span>× {formatNumber(entry.factor, 3)}</span>
                        {entry.type === 'marinade' && entry.meatName ? <span>{entry.meatName}</span> : null}
                      </div>
                    </div>
                    <div className="record-actions">
                      <button type="button" className="icon-btn" onClick={() => setDetailEntry(entry)} aria-label="查看详情" title="查看详情">
                        <Icon name="eye" size={18} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => {
                          setDetailEntry(null);
                          setEditingEntry(entry);
                        }}
                        aria-label="修改记录"
                        title="修改记录"
                      >
                        <Icon name="edit" size={18} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger"
                        onClick={() => setDeletingEntry(entry)}
                        aria-label="删除记录"
                        title="删除记录"
                      >
                        <Icon name="trash" size={18} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="panel help-panel">
            <div className="help-row">
              <span className="help-icon"><Icon name="check" size={17} /></span>
              <span><strong>自动保存</strong>：每次添加、修改、删除后立即写入本机。</span>
            </div>
            <div className="help-row">
              <span className="help-icon"><Icon name="share" size={17} /></span>
              <span><strong>办公室查看</strong>：到「统计分析」生成分享链接或下载 Excel。</span>
            </div>
            <div className="help-row">
              <span className="help-icon"><Icon name="shield" size={17} /></span>
              <span>历史记录保存录入时的配方快照，改配方不会改历史。</span>
            </div>
          </div>
        </aside>
      </section>

      {(selectedRecipe || editingEntry) && (
        <EntryFormModal
          key={editingEntry?.id ?? selectedRecipe?.id}
          recipe={(editingEntry?.recipeSnapshot ?? selectedRecipe) as Recipe}
          entry={editingEntry ?? undefined}
          today={today}
          onClose={() => {
            setSelectedRecipe(null);
            setEditingEntry(null);
          }}
          onSave={(weight, multiplier, note) => {
            if (editingEntry) {
              onUpdateEntry(editingEntry, weight, multiplier, note);
              notify('success', `已更新：${editingEntry.recipeName} ${formatNumber(weight, 2)} kg`);
            } else if (selectedRecipe) {
              onAddEntry(selectedRecipe, weight, multiplier, note);
              notify('success', `已记录：${selectedRecipe.name} ${formatNumber(weight, 2)} kg`);
            }
            setSelectedRecipe(null);
            setEditingEntry(null);
          }}
          notify={notify}
        />
      )}

      {detailEntry ? (
        <EntryDetailModal
          entry={detailEntry}
          onClose={() => setDetailEntry(null)}
          onEdit={() => {
            setEditingEntry(detailEntry);
            setDetailEntry(null);
          }}
          onDelete={() => {
            setDeletingEntry(detailEntry);
            setDetailEntry(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deletingEntry)}
        title="删除这条记录？"
        confirmText="确认删除"
        danger
        onCancel={() => setDeletingEntry(null)}
        onConfirm={handleDelete}
      >
        <p>
          将删除 <strong>{deletingEntry?.recipeName}</strong>（{formatNumber(deletingEntry?.actualWeight ?? 0, 2)} kg）
          这条记录。删除后统计和 Excel 会同步更新，且无法撤销。
        </p>
      </ConfirmDialog>
    </div>
  );
}

function EntryFormModal({
  recipe,
  entry,
  today,
  onClose,
  onSave,
  notify,
}: {
  recipe: Recipe;
  entry?: Entry;
  today: string;
  onClose: () => void;
  onSave: (weight: number, multiplier?: number, note?: string) => void;
  notify: (type: 'success' | 'error' | 'info' | 'warning', text: string) => void;
}) {
  const [weight, setWeight] = useState(entry ? String(entry.actualWeight) : '');
  const [multiplier, setMultiplier] = useState(entry?.multiplier ?? 1);
  const [note, setNote] = useState(entry?.note ?? '');
  const [showAll, setShowAll] = useState(false);

  const parsedWeight = Number(weight);
  const validWeight = Number.isFinite(parsedWeight) && parsedWeight > 0;
  const needsMultiplier = recipe.kind === 'sauce' && !recipe.standardBatchWeight;
  const computed = useMemo(() => {
    if (!validWeight) return null;
    return computeRecipe(recipe, parsedWeight, needsMultiplier ? multiplier : undefined);
  }, [recipe, parsedWeight, validWeight, needsMultiplier, multiplier]);

  const blocked = recipe.status === 'blocked';
  const lines = computed?.lines ?? [];
  const visibleIngredients = showAll ? recipe.ingredients : recipe.ingredients.slice(0, 6);
  const computedById = new Map(lines.map((line) => [line.ingredientId, line]));

  const save = () => {
    if (blocked) {
      notify('error', '该配方已锁定，请管理员核对后再使用');
      return;
    }
    if (!validWeight) {
      notify('warning', '请填写大于 0 的实际重量');
      return;
    }
    if (needsMultiplier && (!Number.isFinite(multiplier) || multiplier <= 0)) {
      notify('warning', '请填写有效的标准配方倍率');
      return;
    }
    onSave(parsedWeight, needsMultiplier ? multiplier : undefined, note.trim() || undefined);
  };

  return (
    <Modal
      open
      title={entry ? `修改记录 · ${recipe.name}` : recipe.name}
      subtitle={
        entry
          ? '使用录入时的配方快照重新计算，不会套用后来修改的新配方。'
          : `${recipe.sourceFile} / ${recipe.sourceSheet} · 标准配方预览`
      }
      onClose={onClose}
      size="lg"
      className="entry-form-modal"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>取消</button>
          <button type="button" className="btn btn-primary btn-lg" onClick={save} disabled={blocked}>
            <Icon name={entry ? 'save' : 'plus'} size={20} />
            {entry ? '保存修改' : '添加记录'}
          </button>
        </>
      }
    >
      {blocked ? (
        <div className="alert alert-danger">
          <Icon name="lock" size={20} />
          <div>
            <strong>该配方已锁定，暂不能录入</strong>
            <p>请管理员在「配方管理」中核对并解除锁定。</p>
          </div>
        </div>
      ) : null}
      {recipe.status === 'needs-review' && !blocked ? (
        <div className="alert alert-warning">
          <Icon name="alert" size={20} />
          <div>
            <strong>该配方有待核对项</strong>
            <ul>
              {recipe.issues.slice(0, 4).map((issue) => <li key={issue}>{issue}</li>)}
            </ul>
          </div>
        </div>
      ) : null}

      <div className="form-hero">
        <div className="form-hero-icon">
          <Icon name={recipe.kind === 'sauce' ? 'flask' : 'meat'} size={30} />
        </div>
        <div>
          <span className="form-hero-label">{recipe.kind === 'sauce' ? '复合酱料' : '肉类腌制'}</span>
          <strong>{recipe.name}</strong>
          <span className="form-hero-meta">
            {recipe.kind === 'sauce'
              ? recipe.standardBatchWeight
                ? `标准批次产量 ${formatNumber(recipe.standardBatchWeight)} kg`
                : '源表未提供标准批次产量'
              : `${recipe.meatName} · 标准肉量 ${formatNumber(recipe.standardMeatWeight)} kg`}
          </span>
        </div>
        <StatusBadge status={recipe.status} />
      </div>

      <div className="input-section">
        <label className="big-field">
          <span className="big-field-label">
            {recipe.kind === 'sauce' ? '实际调配重量' : '实际腌制肉量'}
            <em>{today}</em>
          </span>
          <div className="big-input-wrap">
            <input
              autoFocus
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={weight}
              onChange={(event) => setWeight(event.target.value)}
              placeholder="0.00"
              aria-label={recipe.kind === 'sauce' ? '实际调配重量（kg）' : '实际腌制肉量（kg）'}
            />
            <span className="big-input-unit">kg</span>
          </div>
        </label>
        <div className="quick-add-row" aria-label="快速增加重量">
          <span>快速增加</span>
          {[10, 25, 50].map((delta) => (
            <button
              type="button"
              key={delta}
              className="chip"
              onClick={() => setWeight(String((Number(weight) || 0) + delta))}
            >
              +{delta} kg
            </button>
          ))}
        </div>

        {needsMultiplier ? (
          <div className="multiplier-box">
            <div className="multiplier-head">
              <div>
                <strong>本次按标准配方几倍调配？</strong>
                <p>该酱料源表没有标准批次产量，系统不能把原料总重当成成品产量。请按实际调配的“标准配方份数”选择；管理员设置批次产量后会自动改用重量÷批次产量。</p>
              </div>
            </div>
            <div className="multiplier-options">
              {[0.25, 0.5, 1, 1.5, 2, 3].map((value) => (
                <button
                  type="button"
                  key={value}
                  className={`chip ${multiplier === value ? 'active' : ''}`}
                  onClick={() => setMultiplier(value)}
                >
                  {value}×
                </button>
              ))}
              <label className="multiplier-custom">
                自定义
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={multiplier}
                  onChange={(event) => setMultiplier(Number(event.target.value))}
                />
              </label>
            </div>
            {entry && entry.calculationMode === 'multiplier' ? (
              <p className="field-help" style={{ marginTop: 8 }}>
                修改实际重量时，系统会按这条历史记录隐含的标准批次自动换算倍率；如果手动改倍率，则以手动值为准。
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="calc-banner">
          <span className="calc-icon"><Icon name="scale" size={19} /></span>
          <div>
            <strong>{computed ? computed.label : '填写重量后自动计算 BOM 消耗'}</strong>
            {computed ? (
              <p>
                本次将拆解 {computed.lines.length} 种原料，按比例自动计算每种基础调料/腌制料消耗。
              </p>
            ) : (
              <p>不需要逐项填写调料，系统会按标准 BOM 自动拆解。</p>
            )}
          </div>
        </div>
      </div>

      <div className="bom-preview">
        <div className="bom-preview-head">
          <div>
            <h3>标准配方与本次消耗</h3>
            <p>标准用量来自 {recipe.sourceFile} / {recipe.sourceSheet}，原始单位保留。</p>
          </div>
          {recipe.ingredients.length > 6 ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAll((value) => !value)}>
              {showAll ? '收起' : `展开全部 ${recipe.ingredients.length} 项`}
              <Icon name="chevron" size={15} style={{ transform: showAll ? 'rotate(180deg)' : undefined }} />
            </button>
          ) : null}
        </div>
        <div className="bom-table-wrap">
          <table className="bom-table">
            <thead>
              <tr>
                <th>原料 / 腌制料</th>
                <th className="num">标准用量</th>
                <th className="num">本次消耗</th>
                <th>单位</th>
              </tr>
            </thead>
            <tbody>
              {visibleIngredients.map((ingredient) => {
                const line = computedById.get(ingredient.id);
                const isMissing = ingredient.amount === null;
                return (
                  <tr key={ingredient.id} className={isMissing ? 'missing-row' : ''}>
                    <td>
                      <span className="ingredient-name">{ingredient.name}</span>
                      {ingredient.originalName !== ingredient.name ? (
                        <small className="ingredient-origin">源表：{ingredient.originalName}</small>
                      ) : null}
                      {ingredient.packageSizeGrams ? (
                        <small className="ingredient-origin">1 {ingredient.unit} ≈ {ingredient.packageSizeGrams} g</small>
                      ) : null}
                    </td>
                    <td className="num">{isMissing ? <Badge tone="amber">待确认</Badge> : formatNorm(ingredient.amount)}</td>
                    <td className="num">
                      {line ? (
                        <strong>{formatNorm(line.quantity)}</strong>
                      ) : isMissing ? (
                        <span className="muted">未计入</span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>{ingredient.unit}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {recipe.notes.length > 0 ? (
          <div className="bom-notes">
            {recipe.notes.map((noteText) => <p key={noteText}>{noteText}</p>)}
          </div>
        ) : null}
      </div>

      <label className="field note-field">
        <span>备注（可选）</span>
        <input
          type="text"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="例如：午市加急、批次编号等"
          maxLength={200}
        />
      </label>
    </Modal>
  );
}

function formatNorm(value: number | null): string {
  if (value === null) return '—';
  return formatNumber(value, 3);
}

function EntryDetailModal({
  entry,
  onClose,
  onEdit,
  onDelete,
}: {
  entry: Entry;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <Modal
      open
      title={`记录详情 · ${entry.recipeName}`}
      subtitle={`${entry.date} ${formatTime(entry.createdAt)} · ${entry.type === 'sauce' ? '复合酱料' : '肉类腌制'}`}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>关闭</button>
          <button type="button" className="btn btn-danger-soft" onClick={onDelete}>
            <Icon name="trash" size={17} />删除
          </button>
          <button type="button" className="btn btn-primary" onClick={onEdit}>
            <Icon name="edit" size={17} />修改
          </button>
        </>
      }
    >
      <div className="detail-kpis">
        <div><span>实际重量</span><strong>{formatNumber(entry.actualWeight, 2)} kg</strong></div>
        <div><span>计算倍率</span><strong>{formatNumber(entry.factor, 3)}×</strong></div>
        <div><span>拆解原料</span><strong>{entry.computed.length} 种</strong></div>
        <div><span>配方版本</span><strong>v{entry.recipeVersion}</strong></div>
      </div>
      <div className="calc-banner slim">
        <span className="calc-icon"><Icon name="info" size={18} /></span>
        <div>
          <strong>{entry.calculationLabel}</strong>
          <p>{entry.calculationMode === 'multiplier' ? '该记录按录入时选择的标准配方倍率计算。' : '按录入时配方快照计算，后续修改配方不影响本记录。'}</p>
        </div>
      </div>
      <div className="bom-table-wrap">
        <table className="bom-table">
          <thead>
            <tr><th>原料</th><th className="num">标准用量</th><th className="num">实际消耗</th><th>单位</th></tr>
          </thead>
          <tbody>
            {entry.computed.map((line) => (
              <tr key={line.ingredientId}>
                <td>{line.name}</td>
                <td className="num">{formatNorm(line.standardAmount)}</td>
                <td className="num"><strong>{formatNorm(line.quantity)}</strong></td>
                <td>{line.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="detail-source">
        <Icon name="file" size={16} />
        配方快照：{entry.recipeSnapshot.sourceFile} / {entry.recipeSnapshot.sourceSheet} · 版本 v{entry.recipeVersion}
      </div>
      {entry.note ? <div className="detail-note"><strong>备注：</strong>{entry.note}</div> : null}
    </Modal>
  );
}

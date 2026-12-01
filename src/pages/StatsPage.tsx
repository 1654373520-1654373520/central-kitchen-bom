import { useMemo, useState } from 'react';
import type { AggregateRow, Entry, ToastType } from '../types';
import { aggregateEntries, unitCategory } from '../lib/bom';
import { addDays, formatDateCN, formatTime, relativeDateLabel, toDateKey } from '../lib/date';
import { formatGrams, formatNumber, formatQty } from '../lib/format';
import { downloadTextFile, shareJson, buildSharePayload, buildShareUrl, encodeSharePayload, shareLengthInfo } from '../lib/share';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { Badge, EmptyState, SearchBox, StatCard } from '../components/UI';

type StatsMode = 'all' | 'sauce' | 'marinade' | 'records';

interface StatsPageProps {
  date: string;
  entries: Entry[];
  onDateChange: (date: string) => void;
  notify: (type: ToastType, text: string) => void;
}

const MODE_LABELS: Array<{ key: StatsMode; label: string; help: string }> = [
  { key: 'all', label: '综合消耗', help: '酱料 + 腌制合并' },
  { key: 'sauce', label: '复合酱料', help: '按酱料记录拆解' },
  { key: 'marinade', label: '肉类腌制', help: '按腌制记录拆解' },
  { key: 'records', label: '原始记录', help: '当天全部录入' },
];

export function StatsPage({ date, entries, onDateChange, notify }: StatsPageProps) {
  const [mode, setMode] = useState<StatsMode>('all');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [detail, setDetail] = useState<Entry | null>(null);

  const dayEntries = useMemo(
    () => entries.filter((entry) => entry.date === date).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [entries, date],
  );
  const sauceEntries = dayEntries.filter((entry) => entry.type === 'sauce');
  const marinadeEntries = dayEntries.filter((entry) => entry.type === 'marinade');
  const sauceWeight = sauceEntries.reduce((sum, entry) => sum + entry.actualWeight, 0);
  const marinadeWeight = marinadeEntries.reduce((sum, entry) => sum + entry.actualWeight, 0);

  const sourceEntries =
    mode === 'sauce' ? sauceEntries : mode === 'marinade' ? marinadeEntries : dayEntries;
  const rows = useMemo(() => aggregateEntries(sourceEntries), [sourceEntries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (category !== 'all' && row.category !== category) return false;
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.sources.some((source) => source.recipeName.toLowerCase().includes(q))
      );
    });
  }, [rows, query, category]);

  const handleExcel = async () => {
    if (dayEntries.length === 0) {
      notify('warning', '当天没有记录，无法导出 Excel');
      return;
    }
    const { downloadDailyExcel } = await import('../lib/excel');
    downloadDailyExcel(date, dayEntries);
    notify('success', `Excel 已生成：每日物料消耗统计_${date}.xlsx`);
  };

  const today = toDateKey();
  return (
    <div className="page stats-page">
      <section className="page-heading">
        <div>
          <div className="eyebrow"><Icon name="chart" size={14} /> 办公室统计分析端</div>
          <h1>当日物料消耗统计</h1>
          <p className="page-subtitle">自动拆解 BOM，合并相同基础调料，支持分享链接与 Excel 下载。</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="btn btn-outline" onClick={() => setShareOpen(true)} disabled={dayEntries.length === 0}>
            <Icon name="share" size={18} /> 生成分享链接
          </button>
          <button type="button" className="btn btn-primary" onClick={handleExcel} disabled={dayEntries.length === 0}>
            <Icon name="download" size={18} /> 下载 Excel
          </button>
        </div>
      </section>

      <section className="date-toolbar panel">
        <div className="date-nav">
          <button type="button" className="icon-btn" onClick={() => onDateChange(addDays(date, -1))} aria-label="前一天">
            <Icon name="left" size={20} />
          </button>
          <label className="date-display">
            <Icon name="calendar" size={19} />
            <span>
              <strong>{formatDateCN(date)}</strong>
              <small>{relativeDateLabel(date)} · {dayEntries.length} 条记录</small>
            </span>
            <input type="date" value={date} onChange={(event) => event.target.value && onDateChange(event.target.value)} aria-label="选择日期" />
          </label>
          <button type="button" className="icon-btn" onClick={() => onDateChange(addDays(date, 1))} aria-label="后一天">
            <Icon name="right" size={20} />
          </button>
          {date !== today ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDateChange(today)}>回到今天</button>
          ) : null}
        </div>
        <div className="date-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => notify('info', '统计数据由当天记录实时计算；修改配方不会改变历史记录。')}>
            <Icon name="info" size={16} /> 统计口径
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => exportJson(dayEntries, date, notify)} disabled={dayEntries.length === 0}>
            <Icon name="file" size={16} /> JSON 备份
          </button>
        </div>
      </section>

      <section className="stat-grid">
        <StatCard label="今日录入" value={dayEntries.length} suffix="条" icon="file" tone="blue" hint={`${sauceEntries.length} 条酱料 · ${marinadeEntries.length} 条腌制`} />
        <StatCard label="调配总重量" value={formatNumber(sauceWeight, 2)} suffix="kg" icon="flask" tone="green" hint="所有酱料记录实际重量之和" />
        <StatCard label="腌制总肉量" value={formatNumber(marinadeWeight, 2)} suffix="kg" icon="meat" tone="amber" hint="所有腌制记录实际肉量之和" />
        <StatCard label="基础调料种类" value={rows.length} suffix="项" icon="database" tone="purple" hint="按名称 + 单位分别统计" />
      </section>

      <section className="panel stats-panel">
        <div className="stats-tabs" role="tablist" aria-label="统计视图">
          {MODE_LABELS.map((item) => (
            <button
              type="button"
              key={item.key}
              role="tab"
              aria-selected={mode === item.key}
              className={`stats-tab ${mode === item.key ? 'active' : ''}`}
              onClick={() => {
                setMode(item.key);
                setExpanded(null);
              }}
            >
              <strong>{item.label}</strong>
              <small>{item.help}</small>
            </button>
          ))}
        </div>

        {mode === 'records' ? (
          <RecordsView entries={dayEntries} onView={setDetail} />
        ) : (
          <>
            <div className="stats-toolbar">
              <SearchBox
                value={query}
                onChange={setQuery}
                placeholder="搜索调料名称，或输入酱料/腌制配方名"
              />
              <div className="filter-group">
                <label className="select-field">
                  <span>类别</span>
                  <select value={category} onChange={(event) => setCategory(event.target.value)}>
                    <option value="all">全部类别</option>
                    <option value="重量">重量单位（g / kg / 斤 / 两 / 钱）</option>
                    <option value="包装">包装单位（包 / 瓶 / 罐 / 盒 / 支）</option>
                    <option value="其他">其他单位</option>
                  </select>
                </label>
                {(query || category !== 'all') ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setQuery(''); setCategory('all'); }}>
                    清除筛选
                  </button>
                ) : null}
              </div>
            </div>

            <div className="stats-caption">
              <span>
                共 <strong>{filtered.length}</strong> 种调料 / 单位组合
                {mode === 'sauce' ? ' · 仅统计复合酱料' : mode === 'marinade' ? ' · 仅统计肉类腌制' : ' · 酱料与腌制合并'}
              </span>
              <span className="muted small">点击调料行可查看被哪些配方消耗</span>
            </div>

            {filtered.length === 0 ? (
              <EmptyState
                icon="database"
                title={dayEntries.length === 0 ? '当天还没有数据' : '没有匹配的调料'}
                description={dayEntries.length === 0 ? '在车间端录入后，这里会自动汇总。也可以切换到其他日期。' : '尝试修改关键词或类别筛选。'}
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table stats-table">
                  <thead>
                    <tr>
                      <th>调料名称</th>
                      <th>类别</th>
                      {mode !== 'marinade' ? <th className="num">复合酱料消耗</th> : null}
                      {mode !== 'sauce' ? <th className="num">腌制消耗</th> : null}
                      <th className="num">总消耗</th>
                      <th>单位</th>
                      <th className="num">来源</th>
                      <th aria-label="展开" />
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((row) => {
                      const open = expanded === row.key;
                      return (
                        <StatsRow
                          key={row.key}
                          row={row}
                          open={open}
                          mode={mode}
                          onToggle={() => setExpanded(open ? null : row.key)}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      {detail ? <RecordDetail entry={detail} onClose={() => setDetail(null)} /> : null}

      <ShareModal
        open={shareOpen}
        date={date}
        entries={dayEntries}
        onClose={() => setShareOpen(false)}
        notify={notify}
      />
    </div>
  );
}

function StatsRow({
  row,
  open,
  mode,
  onToggle,
}: {
  row: AggregateRow;
  open: boolean;
  mode: StatsMode;
  onToggle: () => void;
}) {
  const grouped = new Map<string, { type: string; recipeName: string; qty: number; unit: string; time: string; entryId: string }>();
  for (const source of row.sources) {
    const key = `${source.entryId}|${source.type}|${source.recipeName}`;
    const current = grouped.get(key);
    if (current) current.qty += source.quantity;
    else grouped.set(key, {
      type: source.type,
      recipeName: source.recipeName,
      qty: source.quantity,
      unit: source.unit,
      time: source.time,
      entryId: source.entryId,
    });
  }
  const sources = [...grouped.values()];
  return (
    <>
      <tr className={`stats-row ${open ? 'open' : ''}`} onClick={onToggle}>
        <td>
          <button type="button" className="ingredient-btn">
            <span>{row.name}</span>
            {row.equivalentGrams !== null && row.category === '包装' ? (
              <small>≈ {formatGrams(row.equivalentGrams)}</small>
            ) : null}
          </button>
        </td>
        <td><Badge tone={row.category === '包装' ? 'amber' : row.category === '重量' ? 'blue' : 'neutral'}>{row.category}</Badge></td>
        {mode !== 'marinade' ? <td className="num">{formatNumber(row.sauceQty)}</td> : null}
        {mode !== 'sauce' ? <td className="num">{formatNumber(row.marinadeQty)}</td> : null}
        <td className="num total-cell">{formatNumber(row.totalQty)}</td>
        <td><span className="unit-pill">{row.unit}</span></td>
        <td className="num"><Badge tone="neutral">{sources.length}</Badge></td>
        <td><Icon name="chevron" size={17} className={open ? 'rotate-180' : ''} /></td>
      </tr>
      {open ? (
        <tr className="source-row">
          <td colSpan={mode === 'all' ? 8 : 7}>
            <div className="source-panel">
              <div className="source-panel-head">
                <strong>{row.name} · 消耗来源</strong>
                <span>按记录汇总，点击来源可查看原始记录</span>
              </div>
              <div className="source-grid">
                {sources.map((source) => (
                  <div className="source-item" key={`${source.entryId}-${source.type}`}>
                    <Badge tone={source.type === 'sauce' ? 'blue' : 'purple'}>{source.type === 'sauce' ? '酱料' : '腌制'}</Badge>
                    <div>
                      <strong>{source.recipeName}</strong>
                      <small>{source.time} · 记录 {source.entryId.slice(-5)}</small>
                    </div>
                    <span>{formatQty(source.qty, source.unit)}</span>
                  </div>
                ))}
              </div>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function RecordsView({ entries, onView }: { entries: Entry[]; onView: (entry: Entry) => void }) {
  if (entries.length === 0) {
    return <EmptyState icon="file" title="当天没有原始记录" description="在车间端录入后，这里会显示每条记录的原始重量和配方版本。" />;
  }
  return (
    <div className="table-wrap records-view">
      <table className="data-table">
        <thead>
          <tr>
            <th>时间</th>
            <th>类型</th>
            <th>配方</th>
            <th>肉类</th>
            <th className="num">实际重量</th>
            <th className="num">倍率</th>
            <th className="num">原料行</th>
            <th>计算方式</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id} onClick={() => onView(entry)} className="clickable-row">
              <td><span className="mono">{formatTime(entry.createdAt)}</span></td>
              <td><Badge tone={entry.type === 'sauce' ? 'blue' : 'purple'}>{entry.type === 'sauce' ? '酱料' : '腌制'}</Badge></td>
              <td><strong>{entry.recipeName}</strong><small className="block-muted">v{entry.recipeVersion} · {entry.recipeSnapshot.sourceSheet}</small></td>
              <td>{entry.meatName || '—'}</td>
              <td className="num">{formatNumber(entry.actualWeight, 2)} kg</td>
              <td className="num">{formatNumber(entry.factor, 3)}×</td>
              <td className="num">{entry.computed.length}</td>
              <td><span className="muted small">{entry.calculationMode === 'multiplier' ? '标准配方倍率' : entry.calculationMode === 'batch-weight' ? '重量÷批次产量' : '肉量÷标准肉量'}</span></td>
              <td><Icon name="eye" size={17} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RecordDetail({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  return (
    <Modal
      open
      title={`记录明细 · ${entry.recipeName}`}
      subtitle={`${entry.date} ${formatTime(entry.createdAt)} · ${entry.type === 'sauce' ? '复合酱料' : '肉类腌制'}`}
      onClose={onClose}
      size="lg"
      footer={<button type="button" className="btn btn-primary" onClick={onClose}>关闭</button>}
    >
      <div className="detail-kpis">
        <div><span>实际重量</span><strong>{formatNumber(entry.actualWeight, 2)} kg</strong></div>
        <div><span>BOM 倍率</span><strong>{formatNumber(entry.factor, 3)}×</strong></div>
        <div><span>拆解原料</span><strong>{entry.computed.length} 种</strong></div>
        <div><span>配方版本</span><strong>v{entry.recipeVersion}</strong></div>
      </div>
      <div className="calc-banner slim">
        <span className="calc-icon"><Icon name="info" size={18} /></span>
        <div><strong>{entry.calculationLabel}</strong><p>{entry.recipeSnapshot.sourceFile} / {entry.recipeSnapshot.sourceSheet}</p></div>
      </div>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>原料</th><th className="num">标准用量</th><th className="num">实际消耗</th><th>单位</th></tr></thead>
          <tbody>
            {entry.computed.map((line) => (
              <tr key={line.ingredientId}>
                <td>{line.name}</td>
                <td className="num">{formatNumber(line.standardAmount)}</td>
                <td className="num"><strong>{formatNumber(line.quantity)}</strong></td>
                <td>{line.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function ShareModal({
  open,
  date,
  entries,
  onClose,
  notify,
}: {
  open: boolean;
  date: string;
  entries: Entry[];
  onClose: () => void;
  notify: (type: ToastType, text: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const payload = useMemo(() => (open ? buildSharePayload(entries, date) : null), [open, entries, date]);
  const url = useMemo(() => (payload ? buildShareUrl(payload) : ''), [payload]);
  const info = useMemo(() => (url ? shareLengthInfo(url) : null), [url]);
  const encoded = payload ? encodeSharePayload(payload) : '';
  const tooLong = info?.level === 'too-long';

  const copy = async () => {
    if (!url || tooLong) return;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const textarea = document.getElementById('share-url-textarea') as HTMLTextAreaElement | null;
      textarea?.select();
      document.execCommand('copy');
    }
    setCopied(true);
    notify('success', '分享链接已复制，可通过微信发送给办公室');
    window.setTimeout(() => setCopied(false), 2500);
  };

  const downloadJson = () => {
    if (!payload) return;
    downloadTextFile(`分享数据_${date}.json`, shareJson(payload));
    notify('success', '分享数据 JSON 已下载，可发送给办公室后从「数据与备份」导入');
  };

  return (
    <Modal
      open={open}
      title="生成当天数据分享链接"
      subtitle={`${date} · 链接包含完整数据快照，打开后只读展示，不覆盖办公室本机配方`}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>关闭</button>
          <button type="button" className="btn btn-outline" onClick={downloadJson}>
            <Icon name="download" size={17} /> 下载 JSON
          </button>
          <button type="button" className="btn btn-primary" onClick={copy} disabled={tooLong || !url}>
            <Icon name={copied ? 'check' : 'copy'} size={17} /> {copied ? '已复制' : '复制链接'}
          </button>
        </>
      }
    >
      {entries.length === 0 ? (
        <EmptyState icon="share" title="当天没有可分享的数据" description="先在车间端录入记录，再生成分享链接。" />
      ) : (
        <>
          <div className="share-summary">
            <div><span>快照日期</span><strong>{date}</strong></div>
            <div><span>记录数</span><strong>{entries.length} 条</strong></div>
            <div><span>酱料 / 腌制</span><strong>{entries.filter((e) => e.type === 'sauce').length} / {entries.filter((e) => e.type === 'marinade').length}</strong></div>
            <div><span>压缩后数据</span><strong>{formatNumber(encoded.length)} 字符</strong></div>
          </div>

          {info?.level === 'too-long' ? (
            <div className="alert alert-danger">
              <Icon name="alert" size={20} />
              <div>
                <strong>链接过长，已阻止复制</strong>
                <p>{info.message}</p>
                <p>系统不会静默截断数据。请下载 JSON 文件，通过微信发送给办公室，在「数据与备份」中导入查看。</p>
              </div>
            </div>
          ) : info?.level === 'warn' ? (
            <div className="alert alert-warning">
              <Icon name="alert" size={20} />
              <div><strong>链接较长，请完整复制</strong><p>{info.message}</p></div>
            </div>
          ) : (
            <div className="alert alert-success">
              <Icon name="check" size={20} />
              <div><strong>链接可正常分享</strong><p>{info?.message}</p></div>
            </div>
          )}

          <label className="field" htmlFor="share-url-textarea">
            <span>分享网址</span>
            <textarea id="share-url-textarea" readOnly value={url} rows={4} onFocus={(event) => event.target.select()} />
          </label>

          <div className="share-steps">
            <div><span>1</span><p>在车间手机点「复制链接」。</p></div>
            <div><span>2</span><p>通过微信发送给办公室电脑。</p></div>
            <div><span>3</span><p>办公室打开链接即可看到当天统计，并可下载 Excel。</p></div>
          </div>

          <div className="meta-note">
            <Icon name="lock" size={16} />
            <span>快照版本 v{payload?.v} · 生成时间 {payload ? new Date(payload.generatedAt).toLocaleString('zh-CN', { hour12: false }) : '—'} · 不依赖 Wi-Fi 或服务器</span>
          </div>
        </>
      )}
    </Modal>
  );
}

function exportJson(entries: Entry[], date: string, notify: (type: ToastType, text: string) => void) {
  if (entries.length === 0) return;
  const payload = buildSharePayload(entries, date);
  downloadTextFile(`分享数据_${date}.json`, shareJson(payload));
  notify('success', '分享数据 JSON 已下载');
}

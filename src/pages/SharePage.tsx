import { useMemo, useState } from 'react';
import type { ShareEntry, SharePayload, ToastType } from '../types';
import { aggregateEntries } from '../lib/bom';
import { formatDateCN, formatTime } from '../lib/date';
import { formatNumber, formatQty } from '../lib/format';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { Badge, EmptyState, StatCard } from '../components/UI';

interface SharePageProps {
  payload: SharePayload;
  onExit: () => void;
  notify: (type: ToastType, text: string) => void;
}

type Mode = 'all' | 'sauce' | 'marinade' | 'records';

export function SharePage({ payload, onExit, notify }: SharePageProps) {
  const [mode, setMode] = useState<Mode>('all');
  const [detail, setDetail] = useState<ShareEntry | null>(null);
  const entries = payload.records;
  const dayEntries = entries;
  const sauce = dayEntries.filter((entry) => entry.type === 'sauce');
  const marinade = dayEntries.filter((entry) => entry.type === 'marinade');
  const sourceEntries = mode === 'sauce' ? sauce : mode === 'marinade' ? marinade : dayEntries;
  const rows = useMemo(() => aggregateEntries(sourceEntries), [sourceEntries]);
  const sauceWeight = sauce.reduce((sum, entry) => sum + entry.actualWeight, 0);
  const marinadeWeight = marinade.reduce((sum, entry) => sum + entry.actualWeight, 0);

  const exportExcel = async () => {
    if (dayEntries.length === 0) {
      notify('warning', '快照中没有记录');
      return;
    }
    const { downloadDailyExcel } = await import('../lib/excel');
    downloadDailyExcel(payload.date, dayEntries);
    notify('success', `Excel 已生成：每日物料消耗统计_${payload.date}.xlsx`);
  };

  const generated = new Date(payload.generatedAt).toLocaleString('zh-CN', { hour12: false });
  return (
    <div className="page share-page">
      <div className="share-banner">
        <div className="share-banner-left">
          <span className="share-banner-icon"><Icon name="eye" size={22} /></span>
          <div>
            <strong>只读分享快照</strong>
            <p>这是车间手机生成的数据快照，不会覆盖办公室电脑上的配方库或本机数据。</p>
          </div>
        </div>
        <div className="share-banner-meta">
          <span>快照生成：{generated}</span>
          <span>校验码：{payload.checksum.slice(0, 8)}</span>
        </div>
      </div>

      <section className="page-heading">
        <div>
          <div className="eyebrow"><Icon name="chart" size={14} /> 办公室统计分析端 · 分享数据</div>
          <h1>当日物料消耗统计</h1>
          <p className="page-subtitle">{formatDateCN(payload.date)} · 数据已在浏览器本地解压并重新汇总，无需服务器。</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="btn btn-outline" onClick={onExit}>
            <Icon name="left" size={18} /> 返回本机系统
          </button>
          <button type="button" className="btn btn-primary" onClick={exportExcel} disabled={dayEntries.length === 0}>
            <Icon name="download" size={18} /> 下载 Excel
          </button>
        </div>
      </section>

      <section className="stat-grid">
        <StatCard label="快照记录" value={dayEntries.length} suffix="条" icon="file" tone="blue" hint={`${sauce.length} 条酱料 · ${marinade.length} 条腌制`} />
        <StatCard label="调配总重量" value={formatNumber(sauceWeight, 2)} suffix="kg" icon="flask" tone="green" hint={`${sauce.length} 条酱料记录`} />
        <StatCard label="腌制总肉量" value={formatNumber(marinadeWeight, 2)} suffix="kg" icon="meat" tone="amber" hint={`${marinade.length} 条腌制记录`} />
        <StatCard label="基础调料种类" value={rows.length} suffix="项" icon="database" tone="purple" hint="按名称 + 单位分别统计" />
      </section>

      <section className="panel stats-panel">
        <div className="stats-tabs">
          {[
            { key: 'all' as const, label: '综合消耗', help: '酱料 + 腌制合并' },
            { key: 'sauce' as const, label: '复合酱料', help: '酱料拆解' },
            { key: 'marinade' as const, label: '肉类腌制', help: '腌制拆解' },
            { key: 'records' as const, label: '原始记录', help: '快照内全部记录' },
          ].map((item) => (
            <button
              type="button"
              key={item.key}
              className={`stats-tab ${mode === item.key ? 'active' : ''}`}
              onClick={() => setMode(item.key)}
            >
              <strong>{item.label}</strong>
              <small>{item.help}</small>
            </button>
          ))}
        </div>

        {mode === 'records' ? (
          <ShareRecords entries={entries} onView={setDetail} />
        ) : (
          <>
            <div className="stats-caption">
              <span>共 <strong>{rows.length}</strong> 种调料 / 单位组合</span>
              <span className="muted small">分享快照中的每条记录都带录入时的计算结果</span>
            </div>
            {rows.length === 0 ? (
              <EmptyState icon="database" title="该视图没有数据" description="切换其他统计视图或查看原始记录。" />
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
                      <th>来源</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const names = [...new Set(row.sources.map((source) => `${source.type === 'sauce' ? '酱料' : '腌制'}·${source.recipeName}`))];
                      return (
                        <tr key={row.key}>
                          <td><strong>{row.name}</strong></td>
                          <td><Badge tone={row.category === '包装' ? 'amber' : 'blue'}>{row.category}</Badge></td>
                          {mode !== 'marinade' ? <td className="num">{formatNumber(row.sauceQty)}</td> : null}
                          {mode !== 'sauce' ? <td className="num">{formatNumber(row.marinadeQty)}</td> : null}
                          <td className="num total-cell">{formatNumber(row.totalQty)}</td>
                          <td><span className="unit-pill">{row.unit}</span></td>
                          <td><span className="muted small">{names.slice(0, 3).join('、')}{names.length > 3 ? ` 等 ${names.length} 个来源` : ''}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      <div className="share-footer-note">
        <Icon name="lock" size={18} />
        <span>只读快照 · 共 {entries.length} 条记录 · 版本 v{payload.v} · 数据校验通过</span>
      </div>

      {detail ? <ShareRecordDetail entry={detail} onClose={() => setDetail(null)} /> : null}
    </div>
  );
}

function ShareRecords({ entries, onView }: { entries: ShareEntry[]; onView: (entry: ShareEntry) => void }) {
  if (entries.length === 0) return <EmptyState icon="file" title="快照中没有记录" />;
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead><tr><th>时间</th><th>类型</th><th>配方</th><th>肉类</th><th className="num">实际重量</th><th className="num">倍率</th><th className="num">原料行</th><th /></tr></thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id} onClick={() => onView(entry)} className="clickable-row">
              <td><span className="mono">{formatTime(entry.createdAt)}</span></td>
              <td><Badge tone={entry.type === 'sauce' ? 'blue' : 'purple'}>{entry.type === 'sauce' ? '酱料' : '腌制'}</Badge></td>
              <td><strong>{entry.recipeName}</strong><small className="block-muted">v{entry.recipeVersion}</small></td>
              <td>{entry.meatName || '—'}</td>
              <td className="num">{formatNumber(entry.actualWeight, 2)} kg</td>
              <td className="num">{formatNumber(entry.factor, 3)}×</td>
              <td className="num">{entry.computed.length}</td>
              <td><Icon name="eye" size={17} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ShareRecordDetail({ entry, onClose }: { entry: ShareEntry; onClose: () => void }) {
  return (
    <Modal
      open
      title={`记录明细 · ${entry.recipeName}`}
      subtitle={`${entry.date} ${formatTime(entry.createdAt)} · 只读快照`}
      onClose={onClose}
      size="lg"
      footer={<button type="button" className="btn btn-primary" onClick={onClose}>关闭</button>}
    >
      <div className="detail-kpis">
        <div><span>实际重量</span><strong>{formatNumber(entry.actualWeight, 2)} kg</strong></div>
        <div><span>倍率</span><strong>{formatNumber(entry.factor, 3)}×</strong></div>
        <div><span>拆解原料</span><strong>{entry.computed.length} 种</strong></div>
        <div><span>计算方式</span><strong>{entry.calculationMode === 'multiplier' ? '标准倍率' : entry.calculationMode === 'batch-weight' ? '重量÷批次' : '肉量÷标准'}</strong></div>
      </div>
      <div className="calc-banner slim">
        <span className="calc-icon"><Icon name="info" size={18} /></span>
        <div><strong>{entry.calculationLabel}</strong><p>该结果已写入分享快照，不会因办公室本机配方变化而改变。</p></div>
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
      {entry.note ? <p className="muted">备注：{entry.note}</p> : null}
    </Modal>
  );
}

import { useMemo, useRef, useState } from 'react';
import type { AppState, SharePayload, ToastType } from '../types';
import { buildBackup, getStorageInfo, isBackup, mergeBackup } from '../lib/store';
import { downloadTextFile, isSharePayload } from '../lib/share';
import { formatDateTime } from '../lib/date';
import { formatNumber } from '../lib/format';
import { Icon } from '../components/Icon';
import { ConfirmDialog, Modal } from '../components/Modal';
import { Badge, EmptyState } from '../components/UI';

interface DataPageProps {
  state: AppState;
  onReplaceState: (state: AppState) => void;
  onMergeState: (state: AppState) => void;
  onOpenShare: (payload: SharePayload) => void;
  onJumpDate: (date: string) => void;
  onReset: () => void;
  notify: (type: ToastType, text: string) => void;
}

export function DataPage({
  state,
  onReplaceState,
  onMergeState,
  onOpenShare,
  onJumpDate,
  onReset,
  notify,
}: DataPageProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pendingBackup, setPendingBackup] = useState<AppState | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [importError, setImportError] = useState('');
  const info = useMemo(() => getStorageInfo(state), [state]);

  const dateStats = useMemo(() => {
    const map = new Map<string, { count: number; sauce: number; marinade: number }>();
    for (const entry of state.entries) {
      const row = map.get(entry.date) ?? { count: 0, sauce: 0, marinade: 0 };
      row.count += 1;
      if (entry.type === 'sauce') row.sauce += 1;
      else row.marinade += 1;
      map.set(entry.date, row);
    }
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [state.entries]);

  const exportBackup = () => {
    const backup = buildBackup(state);
    downloadTextFile(`BOM系统完整备份_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(backup, null, 2));
    notify('success', '完整备份已下载，包含配方、记录和设置');
  };

  const readFile = async (file: File) => {
    setImportError('');
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (isSharePayload(parsed)) {
        onOpenShare(parsed);
        notify('success', '已打开分享数据快照（只读，不会覆盖本机配方）');
        return;
      }
      if (isBackup(parsed)) {
        setPendingBackup(parsed.state);
        return;
      }
      setImportError('无法识别这个 JSON 文件。请选择本系统导出的“完整备份”或“分享数据”。');
    } catch (error) {
      setImportError(error instanceof Error ? error.message : '文件读取失败');
    }
  };

  return (
    <div className="page data-page">
      <section className="page-heading">
        <div>
          <div className="eyebrow"><Icon name="database" size={14} /> 本机数据与备份</div>
          <h1>数据管理</h1>
          <p className="page-subtitle">数据默认保存在当前浏览器；换设备、清理浏览器或重装系统前，请先导出完整备份。</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="btn btn-primary" onClick={exportBackup}>
            <Icon name="download" size={18} /> 导出完整备份
          </button>
          <button type="button" className="btn btn-outline" onClick={() => fileRef.current?.click()}>
            <Icon name="upload" size={18} /> 导入 JSON
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void readFile(file);
              event.target.value = '';
            }}
          />
        </div>
      </section>

      <section className="storage-grid">
        <div className="panel storage-card">
          <div className="storage-head">
            <span className="stat-icon"><Icon name="database" size={22} /></span>
            <div><h2>本机存储</h2><p>localStorage · 自动保存</p></div>
            <Badge tone="green" dot>正常</Badge>
          </div>
          <div className="storage-values">
            <div><span>记录总数</span><strong>{info.recordCount}<small>条</small></strong></div>
            <div><span>配方总数</span><strong>{info.recipeCount}<small>个</small></strong></div>
            <div><span>占用空间</span><strong>{formatNumber(info.bytes / 1024, 1)}<small>KB</small></strong></div>
            <div><span>有数据日期</span><strong>{info.dates.length}<small>天</small></strong></div>
          </div>
          <div className="storage-bar"><span style={{ width: `${Math.min((info.bytes / (5 * 1024 * 1024)) * 100, 100)}%` }} /></div>
          <p className="muted small">浏览器 localStorage 通常有 5–10 MB 上限。当前数据量很小；长期使用建议每月导出完整备份。</p>
        </div>

        <div className="panel backup-card">
          <div className="storage-head">
            <span className="stat-icon"><Icon name="shield" size={22} /></span>
            <div><h2>备份与迁移</h2><p>完整备份 / 分享 JSON</p></div>
          </div>
          <div className="backup-actions">
            <button type="button" className="action-row" onClick={exportBackup}>
              <span><Icon name="download" size={20} /><div><strong>导出完整备份</strong><small>配方 + 历史记录 + 设置，用于换设备或恢复</small></div></span>
              <Icon name="right" size={18} />
            </button>
            <button type="button" className="action-row" onClick={() => fileRef.current?.click()}>
              <span><Icon name="upload" size={20} /><div><strong>导入 JSON 文件</strong><small>支持完整备份，也支持办公室导入车间分享数据</small></div></span>
              <Icon name="right" size={18} />
            </button>
            <a className="action-row" href={`${import.meta.env.BASE_URL}recipe-review.xlsx`} download="配方核对清单.xlsx">
              <span><Icon name="file" size={20} /><div><strong>下载配方核对清单</strong><small>两份源 Excel 的提取结果与待确认项</small></div></span>
              <Icon name="right" size={18} />
            </a>
          </div>
          <div className="alert alert-info compact-alert">
            <Icon name="info" size={18} />
            <div>
              <strong>办公室没有车间 localStorage</strong>
              <p>请让车间在「统计分析」生成分享链接；链接过长时，下载分享 JSON，在办公室用本页「导入 JSON」打开。</p>
            </div>
          </div>
        </div>
      </section>

      <section className="panel history-panel">
        <div className="panel-head">
          <div><h2>历史数据</h2><p>每天独立保存，点击日期查看当天统计</p></div>
          <Badge tone="neutral">{dateStats.length} 天</Badge>
        </div>
        {dateStats.length === 0 ? (
          <EmptyState icon="calendar" title="还没有历史记录" description="在车间端录入后，这里会按日期列出历史数据。" />
        ) : (
          <div className="history-list">
            {dateStats.map(([date, stats]) => (
              <button type="button" className="history-row" key={date} onClick={() => onJumpDate(date)}>
                <span className="history-date"><Icon name="calendar" size={18} /><strong>{date}</strong></span>
                <span className="history-counts">
                  <Badge tone="blue">{stats.sauce} 酱料</Badge>
                  <Badge tone="purple">{stats.marinade} 腌制</Badge>
                  <span className="muted small">共 {stats.count} 条</span>
                </span>
                <span className="history-link">查看统计 <Icon name="right" size={16} /></span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="panel danger-panel">
        <div className="panel-head">
          <div><h2>危险操作</h2><p>会清除当前浏览器中的全部本机数据</p></div>
          <Icon name="alert" size={22} />
        </div>
        <div className="danger-row">
          <div>
            <strong>重置为本机初始配方</strong>
            <p>删除全部录入记录，并恢复两份源 Excel 提取的初始配方。操作不可撤销，请先导出备份。</p>
          </div>
          <button type="button" className="btn btn-danger-soft" onClick={() => setResetOpen(true)}>
            <Icon name="refresh" size={17} /> 重置数据
          </button>
        </div>
      </section>

      {importError ? (
        <div className="alert alert-danger">
          <Icon name="alert" size={19} />
          <div><strong>导入失败</strong><p>{importError}</p></div>
        </div>
      ) : null}

      <Modal
        open={Boolean(pendingBackup)}
        title="导入完整备份"
        subtitle="选择替换或合并。导入前建议先导出当前本机数据。"
        onClose={() => setPendingBackup(null)}
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setPendingBackup(null)}>取消</button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                if (!pendingBackup) return;
                onMergeState(mergeBackup(state, pendingBackup, 'merge'));
                setPendingBackup(null);
                notify('success', '备份已合并，重复记录已自动跳过');
              }}
            >
              合并（保留本机）
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                if (!pendingBackup) return;
                onReplaceState(pendingBackup);
                setPendingBackup(null);
                notify('success', '备份已导入，本机数据已替换');
              }}
            >
              替换本机
            </button>
          </>
        }
      >
        {pendingBackup ? (
          <div className="backup-preview">
            <div><span>备份记录</span><strong>{pendingBackup.entries.length} 条</strong></div>
            <div><span>备份配方</span><strong>{pendingBackup.recipes.sauces.length + pendingBackup.recipes.marinades.length} 个</strong></div>
            <div><span>最后更新</span><strong>{formatDateTime(pendingBackup.updatedAt)}</strong></div>
            <p>「合并」会追加备份中不存在的新记录，保留本机现有配方；「替换」会用备份完全覆盖本机数据。</p>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={resetOpen}
        title="确认重置全部本机数据？"
        confirmText="确认重置"
        danger
        onCancel={() => setResetOpen(false)}
        onConfirm={() => {
          onReset();
          setResetOpen(false);
          notify('success', '已重置为本机初始配方');
        }}
      >
        <p>所有录入记录将被删除，配方恢复为初始提取版本。此操作不可撤销，请确认已经导出完整备份。</p>
      </ConfirmDialog>
    </div>
  );
}

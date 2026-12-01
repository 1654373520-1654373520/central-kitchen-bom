import { Icon } from './Icon';
import { formatTime } from '../lib/date';

export type AppRoute = 'entry' | 'stats' | 'recipes' | 'data';

const NAV: Array<{ key: AppRoute; label: string; short: string; icon: Parameters<typeof Icon>[0]['name'] }> = [
  { key: 'entry', label: '车间录入', short: '录入', icon: 'flask' },
  { key: 'stats', label: '统计分析', short: '统计', icon: 'chart' },
  { key: 'recipes', label: '配方管理', short: '配方', icon: 'book' },
  { key: 'data', label: '数据与备份', short: '数据', icon: 'database' },
];

export function AppHeader({
  route,
  onNavigate,
  lastSavedAt,
  shareMode = false,
  onExitShare,
}: {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  lastSavedAt: string;
  shareMode?: boolean;
  onExitShare?: () => void;
}) {
  return (
    <header className="app-header">
      <div className="header-inner">
        <button type="button" className="brand" onClick={() => onNavigate('entry')} aria-label="返回车间录入">
          <span className="brand-mark">
            <Icon name="logo" size={24} />
          </span>
          <span className="brand-text">
            <strong>每日酱料及腌制物料登记</strong>
            <small>中央厨房 · 复合酱料 / 肉类腌制 BOM 消耗</small>
          </span>
        </button>

        <nav className="main-nav" aria-label="主导航">
          {NAV.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`nav-item ${route === item.key ? 'active' : ''}`}
              onClick={() => onNavigate(item.key)}
            >
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="header-meta">
          {shareMode ? (
            <button type="button" className="btn btn-ghost btn-sm header-exit" onClick={onExitShare}>
              <Icon name="left" size={16} />
              返回本机系统
            </button>
          ) : (
            <span className="save-indicator" title="所有修改都会自动保存到本机">
              <span className="save-dot" />
              已自动保存 {formatTime(lastSavedAt)}
            </span>
          )}
        </div>
      </div>
    </header>
  );
}

export function MobileNav({ route, onNavigate }: { route: AppRoute; onNavigate: (route: AppRoute) => void }) {
  return (
    <nav className="mobile-nav" aria-label="移动端导航">
      {NAV.map((item) => (
        <button
          key={item.key}
          type="button"
          className={route === item.key ? 'active' : ''}
          onClick={() => onNavigate(item.key)}
        >
          <Icon name={item.icon} size={21} />
          <span>{item.short}</span>
        </button>
      ))}
    </nav>
  );
}

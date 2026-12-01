import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

export function Badge({
  children,
  tone = 'neutral',
  dot = false,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'blue' | 'green' | 'amber' | 'red' | 'purple';
  dot?: boolean;
}) {
  return (
    <span className={`badge badge-${tone}`}>
      {dot ? <span className="badge-dot" /> : null}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: 'ready' | 'needs-review' | 'blocked' }) {
  if (status === 'ready') return <Badge tone="green" dot>可用</Badge>;
  if (status === 'needs-review') return <Badge tone="amber" dot>待核对</Badge>;
  return <Badge tone="red" dot>已锁定</Badge>;
}

export function EmptyState({
  icon = 'file',
  title,
  description,
  action,
}: {
  icon?: IconName;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Icon name={icon} size={30} />
      </div>
      <h3>{title}</h3>
      {description ? <p>{description}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

export function StatCard({
  label,
  value,
  suffix,
  icon,
  tone = 'blue',
  hint,
}: {
  label: string;
  value: string | number;
  suffix?: string;
  icon: IconName;
  tone?: 'blue' | 'green' | 'amber' | 'purple' | 'slate';
  hint?: string;
}) {
  return (
    <div className={`stat-card stat-${tone}`}>
      <div className="stat-icon">
        <Icon name={icon} size={22} />
      </div>
      <div className="stat-content">
        <span className="stat-label">{label}</span>
        <strong className="stat-value">
          {value}
          {suffix ? <small>{suffix}</small> : null}
        </strong>
        {hint ? <span className="stat-hint">{hint}</span> : null}
      </div>
    </div>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <label className="search-box">
      <Icon name="search" size={18} />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      {value ? (
        <button type="button" onClick={() => onChange('')} aria-label="清空搜索">
          <Icon name="close" size={16} />
        </button>
      ) : null}
    </label>
  );
}

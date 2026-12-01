import { useEffect } from 'react';
import type { ToastMessage } from '../types';
import { Icon } from './Icon';

interface ToastHostProps {
  toasts: ToastMessage[];
  onDismiss: (id: number) => void;
}

export function ToastHost({ toasts, onDismiss }: ToastHostProps) {
  return (
    <div className="toast-host" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function ToastItem({ toast, onDismiss }: { toast: ToastMessage; onDismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(toast.id), 3600);
    return () => window.clearTimeout(timer);
  }, [toast.id, onDismiss]);

  const icon = toast.type === 'success' ? 'check' : toast.type === 'error' ? 'alert' : toast.type === 'warning' ? 'alert' : 'info';
  return (
    <div className={`toast toast-${toast.type}`} role="status">
      <span className="toast-icon">
        <Icon name={icon} size={18} />
      </span>
      <span>{toast.text}</span>
      <button type="button" className="toast-close" onClick={() => onDismiss(toast.id)} aria-label="关闭提示">
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}

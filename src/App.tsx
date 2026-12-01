import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AppState, Entry, Recipe, SharePayload, ToastMessage, ToastType } from './types';
import { AppHeader, MobileNav, type AppRoute } from './components/AppHeader';
import { ToastHost } from './components/Toast';
import { EntryPage } from './pages/EntryPage';
import { StatsPage } from './pages/StatsPage';
import { RecipesPage } from './pages/RecipesPage';
import { DataPage } from './pages/DataPage';
import { SharePage } from './pages/SharePage';
import { createEntry, updateEntry } from './lib/bom';
import { formatDateCN, toDateKey } from './lib/date';
import { createInitialState } from './lib/seed';
import { clearState, loadState, normalizeState, saveState } from './lib/store';
import { decodeSharePayload, extractShareCode } from './lib/share';
import { Icon } from './components/Icon';

const ROUTES: AppRoute[] = ['entry', 'stats', 'recipes', 'data'];

function routeFromHash(hash: string): AppRoute {
  const cleaned = hash.replace(/^#\/?/, '').split('?')[0];
  return (ROUTES.includes(cleaned as AppRoute) ? cleaned : 'entry') as AppRoute;
}

export default function App() {
  const [state, setState] = useState<AppState>(() => loadState());
  const [hash, setHash] = useState<string>(() => (typeof window === 'undefined' ? '' : window.location.hash));
  const [selectedDate, setSelectedDate] = useState<string>(() => toDateKey());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [lastSavedAt, setLastSavedAt] = useState<string>(new Date().toISOString());
  const [storageError, setStorageError] = useState('');
  const [externalShare, setExternalShare] = useState<SharePayload | null>(null);
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);
  const [shareError, setShareError] = useState('');

  const notify = useCallback((type: ToastType, text: string) => {
    setToasts((current) => [...current.slice(-3), { id: Date.now() + Math.random(), type, text }]);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const code = extractShareCode(hash);
    if (!code) {
      setSharePayload(null);
      setShareError('');
      return;
    }
    try {
      const payload = decodeSharePayload(code);
      setSharePayload(payload);
      setShareError('');
    } catch (error) {
      setSharePayload(null);
      setShareError(error instanceof Error ? error.message : '分享链接解析失败');
    }
  }, [hash]);

  useEffect(() => {
    try {
      saveState(state);
      setLastSavedAt(new Date().toISOString());
      setStorageError('');
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : '本机保存失败');
    }
  }, [state]);

  useEffect(() => {
    const today = toDateKey();
    if (selectedDate > today) setSelectedDate(today);
  }, [selectedDate]);

  const route = externalShare || sharePayload || extractShareCode(hash) ? 'stats' : routeFromHash(hash);
  const inShareMode = Boolean(externalShare || sharePayload || extractShareCode(hash) || shareError);

  const navigate = (next: AppRoute) => {
    setExternalShare(null);
    const target = `#/${next}`;
    if (window.location.hash !== target) window.location.hash = target;
    else setHash(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const exitShare = () => {
    const shareDate = externalShare?.date ?? sharePayload?.date;
    setExternalShare(null);
    setSharePayload(null);
    setShareError('');
    if (shareDate) setSelectedDate(shareDate);
    setHash('#/stats');
    if (window.location.hash !== '#/stats') window.location.hash = '#/stats';
  };

  const addEntry = (recipe: Recipe, weight: number, multiplier?: number, note?: string) => {
    try {
      const entry = createEntry(recipe, weight, toDateKey(), multiplier, note);
      setState((current) => ({ ...current, entries: [...current.entries, entry] }));
      setSelectedDate(entry.date);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : '添加记录失败');
    }
  };

  const editEntry = (entry: Entry, weight: number, multiplier?: number, note?: string) => {
    try {
      const next = updateEntry(entry, weight, multiplier, note);
      setState((current) => ({
        ...current,
        entries: current.entries.map((item) => (item.id === entry.id ? next : item)),
      }));
    } catch (error) {
      notify('error', error instanceof Error ? error.message : '修改记录失败');
    }
  };

  const deleteEntry = (entry: Entry) => {
    setState((current) => ({ ...current, entries: current.entries.filter((item) => item.id !== entry.id) }));
  };

  const saveRecipe = (recipe: Recipe) => {
    setState((current) => {
      const exists = [...current.recipes.sauces, ...current.recipes.marinades].some((item) => item.id === recipe.id);
      if (exists) {
        return {
          ...current,
          recipes: {
            sauces: current.recipes.sauces.map((item) => (item.id === recipe.id ? (recipe as typeof item) : item)),
            marinades: current.recipes.marinades.map((item) => (item.id === recipe.id ? (recipe as typeof item) : item)),
          },
        };
      }
      return {
        ...current,
        recipes: {
          sauces: recipe.kind === 'sauce' ? [...current.recipes.sauces, recipe] : current.recipes.sauces,
          marinades: recipe.kind === 'marinade' ? [...current.recipes.marinades, recipe] : current.recipes.marinades,
        },
      };
    });
  };

  const deleteRecipe = (recipe: Recipe) => {
    setState((current) => ({
      ...current,
      recipes: {
        sauces: current.recipes.sauces.filter((item) => item.id !== recipe.id),
        marinades: current.recipes.marinades.filter((item) => item.id !== recipe.id),
      },
    }));
  };

  const replaceState = (next: AppState) => setState(normalizeState(next));
  const mergeState = (next: AppState) => setState(normalizeState(next));
  const reset = () => {
    clearState();
    setState(createInitialState());
    notify('success', '已重置为本机初始配方');
  };

  const jumpDate = (date: string) => {
    setSelectedDate(date);
    navigate('stats');
  };

  const page = useMemo(() => {
    if (shareError) {
      return (
        <div className="page error-page">
          <div className="error-card panel">
            <span className="error-icon"><Icon name="alert" size={30} /></span>
            <h1>分享链接无法打开</h1>
            <p>{shareError}</p>
            <div className="error-actions">
              <button type="button" className="btn btn-primary" onClick={() => navigate('entry')}>进入本机录入端</button>
              <button type="button" className="btn btn-ghost" onClick={() => { window.location.hash = ''; window.location.reload(); }}>清除链接并刷新</button>
            </div>
          </div>
        </div>
      );
    }
    if (externalShare) {
      return <SharePage payload={externalShare} onExit={exitShare} notify={notify} />;
    }
    if (sharePayload) {
      return <SharePage payload={sharePayload} onExit={exitShare} notify={notify} />;
    }
    if (route === 'stats') {
      return <StatsPage date={selectedDate} entries={state.entries} onDateChange={setSelectedDate} notify={notify} />;
    }
    if (route === 'recipes') {
      return <RecipesPage state={state} onSave={saveRecipe} onDelete={deleteRecipe} notify={notify} />;
    }
    if (route === 'data') {
      return (
        <DataPage
          state={state}
          onReplaceState={replaceState}
          onMergeState={mergeState}
          onOpenShare={(payload) => {
            setExternalShare(payload);
            setSelectedDate(payload.date);
          }}
          onJumpDate={jumpDate}
          onReset={reset}
          notify={notify}
        />
      );
    }
    return (
      <EntryPage
        state={state}
        today={toDateKey()}
        onAddEntry={addEntry}
        onUpdateEntry={editEntry}
        onDeleteEntry={deleteEntry}
        notify={notify}
      />
    );
  }, [externalShare, sharePayload, shareError, route, selectedDate, state, notify]);

  useEffect(() => {
    document.title = inShareMode
      ? `分享快照 · ${sharePayload ? formatDateCN(sharePayload.date) : '物料消耗统计'}`
      : '每日酱料及腌制物料登记';
  }, [inShareMode, sharePayload]);

  return (
    <div className={`app-shell ${inShareMode ? 'in-share-mode' : ''}`}>
      <AppHeader
        route={route}
        onNavigate={navigate}
        lastSavedAt={lastSavedAt}
        shareMode={inShareMode}
        onExitShare={exitShare}
      />
      {storageError ? (
        <div className="storage-warning">
          <Icon name="alert" size={17} />
          本机保存失败：{storageError}。请立即到「数据与备份」导出 JSON，避免数据丢失。
        </div>
      ) : null}
      <main className="app-main">{page}</main>
      {!inShareMode ? <MobileNav route={route} onNavigate={navigate} /> : null}
      <footer className="app-footer">
        <span>中央厨房 BOM 物料消耗统计 · 纯前端 · 数据保存在本机浏览器</span>
        <span>v1.0 · {state.entries.length} 条记录</span>
      </footer>
      <ToastHost toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

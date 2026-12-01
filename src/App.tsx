import { useCallback, useEffect, useRef, useState } from 'react';
import { Zap } from 'lucide-react';
import { TitleBar } from './components/TitleBar';
import { Sidebar, type PageId } from './components/Sidebar';
import { ParticleField } from './components/ParticleField';
import { AddDownload } from './components/AddDownload';
import { Toasts, type ToastItem } from './components/Toasts';
import { DownloadsPage } from './pages/DownloadsPage';
import { SettingsPage } from './pages/SettingsPage';
import { api, errorMessage } from './utils';
import type { AppState, DownloadTask, Settings } from './types';

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [page, setPage] = useState<PageId>('downloads');
  const [addOpen, setAddOpen] = useState(false);
  const [mirrorTesting, setMirrorTesting] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastId = useRef(0);
  const appRef = useRef<HTMLDivElement>(null);
  const pointerFrame = useRef(0);
  const pointer = useRef({ x: 0, y: 0 });

  const toast = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = ++toastId.current;
    setToasts((items) => [...items.slice(-3), { id, message, type }]);
    setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 4200);
  }, []);

  useEffect(() => {
    api.getState().then(setState).catch((error) => toast(`初始化失败：${errorMessage(error)}`, 'error'));
    const offDownload = api.onDownloadEvent((event) => {
      setState((current) => {
        if (!current) return current;
        if (event.type === 'tasks') return { ...current, tasks: event.payload as DownloadTask[] };
        const task = event.payload as DownloadTask;
        const exists = current.tasks.some((item) => item.id === task.id);
        return { ...current, tasks: exists ? current.tasks.map((item) => item.id === task.id ? task : item) : [task, ...current.tasks] };
      });
    });
    const offSettings = api.onSettings((settings) => setState((current) => current ? { ...current, settings } : current));
    const offMirrors = api.onMirrorTesting((event) => {
      setMirrorTesting(event.testing);
      if (!event.testing) api.getState().then(setState).catch(() => {});
      if (event.error) toast(event.error, 'error');
    });
    const offBridge = api.onBridgeError((error) => toast(`浏览器桥接：${error}`, 'error'));
    return () => { offDownload(); offSettings(); offMirrors(); offBridge(); };
  }, [toast]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key.toLowerCase() === 'n') { event.preventDefault(); setPage('downloads'); setAddOpen(true); }
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);

  useEffect(() => () => cancelAnimationFrame(pointerFrame.current), []);

  useEffect(() => {
    if (!state) return;
    const { settings } = state;
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.dataset.accent = settings.accent;
    document.documentElement.classList.toggle('no-animations', !settings.animations);
    document.documentElement.classList.toggle('reduce-transparency', settings.reduceTransparency);
  }, [state?.settings]);

  const run = useCallback(async (action: () => Promise<unknown>, success?: string) => {
    try { const result = await action(); if (success) toast(success, 'success'); return result; }
    catch (error) { toast(errorMessage(error), 'error'); return null; }
  }, [toast]);

  if (!state) return <div className="app-loading"><div className="loading-logo"><Zap size={34} fill="currentColor" /><i /><i /></div><strong>FastDownload</strong><span>正在启动极速引擎</span><div className="loading-line"><i /></div></div>;
  const { tasks, settings, version } = state;
  const activeCount = tasks.filter((task) => ['downloading', 'probing', 'queued'].includes(task.status)).length;
  const update = async (patch: Partial<Settings>) => { await run(async () => { const updated = await api.updateSettings(patch); setState((current) => current ? { ...current, settings: updated } : current); }); };
  const addTasks = async (urls: string[], filename: string) => {
    for (const url of urls) await api.addTask(url, { filename: urls.length === 1 ? filename : '', source: 'manual' });
    toast(urls.length > 1 ? `已添加 ${urls.length} 个下载任务` : '任务已创建，正在优化下载线路', 'success');
  };

  return (
    <div className="app-shell" ref={appRef} onMouseMove={(event) => {
      if (!settings.animations || !appRef.current) return;
      pointer.current = { x: event.clientX, y: event.clientY };
      if (pointerFrame.current) return;
      // Coalesce mousemove into one gradient update per frame. Previously every
      // raw pointer event repainted the full-screen spotlight.
      pointerFrame.current = requestAnimationFrame(() => {
        pointerFrame.current = 0;
        if (!appRef.current) return;
        appRef.current.style.setProperty('--mouse-x', `${pointer.current.x}px`);
        appRef.current.style.setProperty('--mouse-y', `${pointer.current.y}px`);
      });
    }}>
      <div className="aurora aurora-one" /><div className="aurora aurora-two" /><div className="spotlight" /><ParticleField enabled={settings.particles && settings.animations} />
      <TitleBar activeCount={activeCount} bridgeEnabled={settings.bridgeEnabled} />
      <Sidebar page={page} onPage={setPage} activeCount={activeCount} completedCount={tasks.filter((task) => task.status === 'completed').length} version={version} onExtension={() => run(() => api.openExtension(), '已打开浏览器扩展目录')} />
      <main className="main-content">
        {page === 'downloads' && <DownloadsPage tasks={tasks} onAdd={() => setAddOpen(true)} onPause={(id) => run(() => api.pauseTask(id))} onResume={(id) => run(() => api.resumeTask(id))} onRemove={(id, deleteFile) => run(() => api.removeTask(id, deleteFile), '任务已移除')} onOpen={(id) => run(() => api.openTask(id))} onShow={(id) => run(() => api.showTask(id))} onPauseAll={() => run(() => api.pauseAll(), '已暂停全部任务')} onResumeAll={() => run(() => api.resumeAll(), '已恢复可继续的任务')} onClearFinished={() => run(() => api.clearFinished(), '已清理完成的任务记录')} />}
        {page === 'settings' && <SettingsPage settings={settings} version={version} testing={mirrorTesting} onTest={async (url) => { await run(() => api.testMirrors(url)); }} onUpdate={update} onBrowse={async () => { const directory = await api.selectDirectory(); if (directory) await update({ downloadPath: directory }); }} onOpenExtension={async () => { await run(() => api.openExtension()); }} onToast={toast} />}
      </main>
      <AddDownload open={addOpen} settings={settings} onClose={() => setAddOpen(false)} onAdd={addTasks} />
      <Toasts items={toasts} onDismiss={(id) => setToasts((items) => items.filter((item) => item.id !== id))} />
    </div>
  );
}

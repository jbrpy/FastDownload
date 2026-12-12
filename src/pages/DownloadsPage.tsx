import { useMemo, useState } from 'react';
import { Plus, Search, Download, Gauge, CheckCircle2, Pause, Play, Trash2, Sparkles, ArrowDownToLine, ListFilter, Radio } from 'lucide-react';
import type { DownloadTask } from '../types';
import { formatBytes, formatSpeed } from '../utils';
import { TaskCard } from '../components/TaskCard';
import { SpeedChart } from '../components/SpeedChart';

type Filter = 'all' | 'active' | 'completed' | 'paused';

export function DownloadsPage({ tasks, onAdd, onPause, onResume, onRemove, onOpen, onShow, onPauseAll, onResumeAll, onClearFinished }: {
  tasks: DownloadTask[];
  onAdd: () => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRemove: (id: string, deleteFile: boolean) => void;
  onOpen: (id: string) => void;
  onShow: (id: string) => void;
  onPauseAll: () => void;
  onResumeAll: () => void;
  onClearFinished: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const active = tasks.filter((task) => ['downloading', 'probing', 'queued'].includes(task.status));
  const completed = tasks.filter((task) => task.status === 'completed');
  const paused = tasks.filter((task) => ['paused', 'error'].includes(task.status));
  const speed = tasks.reduce((sum, task) => sum + (task.status === 'downloading' ? task.speed : 0), 0);
  const today = new Date().setHours(0, 0, 0, 0);
  const todayBytes = tasks.filter((task) => task.createdAt >= today).reduce((sum, task) => sum + task.downloaded, 0);
  const chartTask = tasks.find((task) => task.status === 'downloading') || tasks.find((task) => task.history?.length);
  const filtered = useMemo(() => tasks.filter((task) => {
    if (filter === 'active' && !['downloading', 'probing', 'queued'].includes(task.status)) return false;
    if (filter === 'completed' && task.status !== 'completed') return false;
    if (filter === 'paused' && !['paused', 'error', 'cancelled'].includes(task.status)) return false;
    return !query || `${task.filename} ${task.url}`.toLowerCase().includes(query.toLowerCase());
  }), [tasks, filter, query]);
  const filters = [{ id: 'all' as const, label: '全部', count: tasks.length }, { id: 'active' as const, label: '进行中', count: active.length }, { id: 'completed' as const, label: '已完成', count: completed.length }, { id: 'paused' as const, label: '已暂停', count: paused.length }];

  return (
    <div className="page downloads-page">
      <div className="page-heading">
        <div><div className="eyebrow"><span /> DOWNLOAD CENTER</div><h1>下载中心</h1><p>多线程极速传输，让每一份等待都更短。</p></div>
        <button className="button primary add-download-button" onClick={onAdd}><Plus size={18} /><span>新建下载</span><kbd>Ctrl N</kbd><i /></button>
      </div>
      <section className="stats-grid">
        <div className="stat-card speed-stat"><div className="stat-icon"><Gauge size={21} /></div><div><span>当前总速度</span><strong>{formatSpeed(speed)}</strong><small className={speed ? 'positive' : ''}><Radio size={11} /> {speed ? '高速传输中' : '等待下载任务'}</small></div><div className={`speed-rings ${speed ? 'spinning' : ''}`}><i /><i /><i /></div></div>
        <div className="stat-card"><div className="stat-icon cyan"><ArrowDownToLine size={21} /></div><div><span>活跃任务</span><strong>{active.length}<em> 个</em></strong><small>{paused.length ? `${paused.length} 个任务已暂停` : '队列运行正常'}</small></div><div className="mini-bars">{[40, 65, 45, 80, 60, 90, 72].map((height, index) => <i key={index} style={{ height: `${speed ? height : 15 + index * 2}%` }} />)}</div></div>
        <div className="stat-card"><div className="stat-icon green"><Download size={21} /></div><div><span>今日已下载</span><strong>{formatBytes(todayBytes)}</strong><small><CheckCircle2 size={11} /> 累计完成 {completed.length} 个文件</small></div><div className="stat-watermark">↓</div></div>
      </section>
      {chartTask && <section className="glass-panel realtime-panel"><div className="realtime-speed"><span><i className={speed ? 'live' : ''} /> REAL-TIME</span><strong>{formatSpeed(chartTask.status === 'downloading' ? chartTask.speed : 0)}</strong><small title={chartTask.filename}>{chartTask.filename}</small></div><SpeedChart history={chartTask.history || []} speed={chartTask.status === 'downloading' ? chartTask.speed : 0} /><div className="thread-visual"><span>并发连接</span><strong>{chartTask.status === 'downloading' ? (chartTask.connections || chartTask.threads || '—') : '—'}</strong><small>{chartTask.supportsRange ? `${chartTask.threads} 个 RANGE 分片` : '自动兼容'}</small></div></section>}
      <section className="tasks-section">
        <div className="task-toolbar">
          <div className="filter-tabs">{filters.map((item) => <button key={item.id} className={filter === item.id ? 'active' : ''} onClick={() => setFilter(item.id)}>{item.label}<span>{item.count}</span></button>)}</div>
          <div className="toolbar-right"><label className="search-box"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索任务" /><kbd>/</kbd></label><button className="icon-button desktop-only" title="全部暂停" onClick={onPauseAll}><Pause size={16} /></button><button className="icon-button desktop-only" title="全部继续" onClick={onResumeAll}><Play size={16} /></button><button className="icon-button desktop-only" title="清理已完成和已取消记录" onClick={onClearFinished}><Trash2 size={16} /></button></div>
        </div>
        <div className="task-list">
          {filtered.map((task, index) => <div className="task-enter" style={{ '--delay': `${Math.min(index * 35, 280)}ms` } as React.CSSProperties} key={task.id}><TaskCard task={task} onPause={() => onPause(task.id)} onResume={() => onResume(task.id)} onRemove={(deleteFile) => onRemove(task.id, deleteFile)} onOpen={() => onOpen(task.id)} onShow={() => onShow(task.id)} /></div>)}
          {!filtered.length && <div className="empty-state"><div className="empty-illustration"><div className="empty-orbit"><Download size={31} /><i /><i /></div><Sparkles size={17} className="empty-spark one" /><Sparkles size={12} className="empty-spark two" /></div><h3>{query || filter !== 'all' ? '没有匹配的任务' : '开始你的第一次极速下载'}</h3><p>{query || filter !== 'all' ? '试试切换筛选条件或搜索其他关键词。' : '粘贴下载链接，智能镜像与多线程引擎会自动完成优化。'}</p>{!query && filter === 'all' && <button className="button primary" onClick={onAdd}><Plus size={16} /> 添加下载链接</button>}</div>}
        </div>
      </section>
      <div className="list-footer"><ListFilter size={12} /> 显示 {filtered.length} / {tasks.length} 个任务<span>任务数据保存在本机</span></div>
    </div>
  );
}

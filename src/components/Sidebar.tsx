import { Download, Settings, Zap, CheckCircle2, Puzzle, Activity } from 'lucide-react';

export type PageId = 'downloads' | 'settings';
const items = [
  { id: 'downloads' as const, label: '下载任务', icon: Download },
  { id: 'settings' as const, label: '偏好设置', icon: Settings },
];

export function Sidebar({ page, onPage, activeCount, completedCount, version, onExtension }: {
  page: PageId;
  onPage: (page: PageId) => void;
  activeCount: number;
  completedCount: number;
  version: string;
  onExtension: () => void;
}) {
  return (
    <aside className="sidebar">
      <div className="logo-block">
        <div className="logo-mark"><Zap size={25} fill="currentColor" /></div>
        <div><strong>Fast<span>Download</span></strong><small>极速 · 不止于快</small></div>
      </div>
      <nav className="side-nav">
        <div className="nav-caption">工作空间</div>
        {items.map(({ id, label, icon: Icon }) => (
          <button key={id} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => onPage(id)}>
            <Icon size={19} />
            <span>{label}</span>
            {id === 'downloads' && activeCount > 0 && <em>{activeCount}</em>}
            {page === id && <i className="nav-active-glow" />}
          </button>
        ))}
      </nav>
      <div className="sidebar-spacer" />
      <button className="extension-card" onClick={onExtension}>
        <span className="extension-icon"><Puzzle size={20} /></span>
        <span><strong>浏览器扩展</strong><small>让浏览器接管下载</small></span>
      </button>
      <div className="engine-status">
        <div className="engine-orbit"><Activity size={17} /><i /></div>
        <div><strong>下载引擎在线</strong><small><CheckCircle2 size={11} /> {completedCount} 个任务已完成</small></div>
      </div>
      <div className="sidebar-footer"><span>FASTDOWNLOAD</span><span>v{version}</span></div>
    </aside>
  );
}

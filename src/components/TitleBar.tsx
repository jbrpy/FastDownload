import { Minus, Square, X, Radio } from 'lucide-react';
import { api } from '../utils';

export function TitleBar({ activeCount, bridgeEnabled }: { activeCount: number; bridgeEnabled: boolean }) {
  return (
    <header className="titlebar">
      <div className="titlebar-brand">
        <span className="brand-mini">F</span>
        <span>FastDownload</span>
      </div>
      <div className="titlebar-center">
        <span className={`live-dot ${activeCount ? 'is-active' : ''}`} />
        {activeCount ? `${activeCount} 个任务正在传输` : '下载引擎已就绪'}
      </div>
      <div className="titlebar-actions">
        <span className={`bridge-indicator ${bridgeEnabled ? 'online' : ''}`} title="浏览器桥接状态">
          <Radio size={13} /> {bridgeEnabled ? '桥接已开启' : '桥接已关闭'}
        </span>
        <button className="window-button" onClick={() => api.windowControl('minimize')} aria-label="最小化"><Minus size={16} /></button>
        <button className="window-button" onClick={() => api.windowControl('maximize')} aria-label="最大化"><Square size={13} /></button>
        <button className="window-button close" onClick={() => api.windowControl('close')} aria-label="关闭"><X size={16} /></button>
      </div>
    </header>
  );
}

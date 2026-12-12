import { memo, useState } from 'react';
import { FileArchive, File as FileIcon, FileImage, FileVideo, FileAudio, FileText, Pause, Play, FolderOpen, Trash2, ExternalLink, ChevronDown, AlertCircle, CheckCircle2, Clock3, Gauge, Layers3, Globe2, X } from 'lucide-react';
import type { DownloadTask } from '../types';
import { formatBytes, formatEta, formatSpeed, percent } from '../utils';

const statusText: Record<string, string> = {
  queued: '等待中', probing: '正在选择镜像', downloading: '下载中', paused: '已暂停', completed: '已完成', error: '下载失败', cancelled: '已取消',
};

function iconFor(filename: string) {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'exe', 'msi', 'msix'].includes(ext)) return FileArchive;
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return FileImage;
  if (['mp4', 'mkv', 'avi', 'mov', 'webm'].includes(ext)) return FileVideo;
  if (['mp3', 'wav', 'flac', 'ogg', 'm4a'].includes(ext)) return FileAudio;
  if (['txt', 'md', 'pdf', 'doc', 'docx'].includes(ext)) return FileText;
  return FileIcon;
}

function TaskCardBase({ task, onPause, onResume, onRemove, onOpen, onShow }: {
  task: DownloadTask;
  onPause: () => void;
  onResume: () => void;
  onRemove: (deleteFile: boolean) => void;
  onOpen: () => void;
  onShow: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const Icon = iconFor(task.filename);
  const progress = percent(task.downloaded, task.total);
  const active = task.status === 'downloading';
  const running = active || task.status === 'probing';
  return (
    <article className={`task-card status-${task.status} ${expanded ? 'expanded' : ''}`}>
      <div className="task-main" onClick={() => setExpanded(!expanded)}>
        <div className={`file-icon ${active ? 'transferring' : ''}`}><Icon size={24} /><span>{task.filename.split('.').pop()?.slice(0, 4).toUpperCase()}</span></div>
        <div className="task-content">
          <div className="task-title-row">
            <h3 title={task.filename}>{task.filename}</h3>
            <span className={`status-badge ${task.status}`}>
              {task.status === 'completed' ? <CheckCircle2 size={12} /> : task.status === 'error' ? <AlertCircle size={12} /> : running ? <i className="status-pulse" /> : <Clock3 size={12} />}
              {statusText[task.status]}
            </span>
            {task.source === 'browser' && <span className="source-badge">浏览器</span>}
          </div>
          <div className="task-meta">
            <span>{task.total ? formatBytes(task.total) : '大小未知'}</span><i />
            {task.threads > 0 && <><span><Layers3 size={12} /> {task.threads} 分片{task.status === 'downloading' && (task.connections || 0) > 0 ? ` · ${task.connections} 并发` : ''}</span><i /></>}
            {task.mirrorName && <><span><Globe2 size={12} /> {task.mirrorName}</span><i /></>}
            <span className="task-url" title={task.url}>{task.url}</span>
          </div>
          <div className="progress-row">
            <div className={`progress-track ${task.status === 'probing' ? 'indeterminate' : ''}`}>
              <div className="progress-fill" style={{ width: `${task.status === 'probing' ? 35 : progress}%` }} />
              {active && <div className="progress-shine" />}
            </div>
            <span className="progress-number">{task.total ? `${progress.toFixed(1)}%` : '—'}</span>
          </div>
          {task.error && <div className="task-error"><AlertCircle size={13} /> {task.error}</div>}
          <div className="task-bottom">
            <span className="downloaded-size">{formatBytes(task.downloaded)} <em>/ {task.total ? formatBytes(task.total) : '未知'}</em></span>
            <div className="transfer-metrics">
              {active && <span className="speed-value"><Gauge size={13} /> {formatSpeed(task.speed)}</span>}
              {active && <span>剩余 {formatEta(task)}</span>}
              {task.status === 'completed' && <span className="complete-label"><CheckCircle2 size={13} /> {task.hash ? 'SHA-256 已校验' : '文件已就绪'}</span>}
              {task.status === 'paused' && task.supportsRange && <span>进度已保存，可断点续传</span>}
            </div>
          </div>
        </div>
        <div className="task-actions" onClick={(event) => event.stopPropagation()}>
          {running || task.status === 'queued' ? <button className="task-action" onClick={onPause} title="暂停"><Pause size={17} /></button> : null}
          {['paused', 'error', 'cancelled'].includes(task.status) && <button className="task-action accent" onClick={onResume} title="继续下载"><Play size={17} /></button>}
          {task.status === 'completed' && <button className="task-action accent" onClick={onOpen} title="打开文件"><ExternalLink size={17} /></button>}
          <button className="task-action" onClick={onShow} title="打开所在文件夹"><FolderOpen size={17} /></button>
          <button className="task-action danger" onClick={() => setConfirming(true)} title="移除任务"><Trash2 size={16} /></button>
          <button className={`task-action expand ${expanded ? 'rotated' : ''}`} onClick={() => setExpanded(!expanded)} title="分片详情"><ChevronDown size={16} /></button>
        </div>
      </div>
      {expanded && <div className="task-details">
        <div className="detail-heading"><span><Layers3 size={14} /> 分片传输详情</span><small>{task.supportsRange ? `${task.segments.length} 个 HTTP Range 分片` : '当前服务器使用单线程兼容模式'}</small></div>
        {task.segments.length > 0 ? <div className="segment-grid">{task.segments.map((segment) => {
          const value = percent(segment.downloaded, segment.end - segment.start + 1);
          return <span key={segment.index} className={value >= 100 ? 'done' : value > 0 ? 'active' : ''} style={{ '--segment-progress': `${value}%` } as React.CSSProperties} title={`分片 ${segment.index + 1} · ${value.toFixed(0)}%`} />;
        })}</div> : <div className="single-stream"><span /><span /><span /></div>}
        <div className="detail-footer"><span>任务 ID · {task.id.slice(0, 8)}</span>{task.hash && <span title={task.hash}>SHA-256 · {task.hash.slice(0, 16)}…</span>}<span>{task.supportsRange ? '支持续传' : '兼容模式'}</span></div>
      </div>}
      {confirming && <div className="remove-confirm" onClick={(event) => event.stopPropagation()}>
        <AlertCircle size={17} /><span>移除这个任务？</span>
        <button onClick={() => { onRemove(false); setConfirming(false); }}>仅移除记录</button>
        {task.status === 'completed' && <button className="danger-text" onClick={() => { onRemove(true); setConfirming(false); }}>同时删除文件</button>}
        <button className="confirm-close" onClick={() => setConfirming(false)}><X size={15} /></button>
      </div>}
    </article>
  );
}

// Task objects are immutable snapshots from the main process. Ignoring new
// closure identities prevents every speed tick from re-rendering all task cards.
export const TaskCard = memo(TaskCardBase, (previous, next) => previous.task === next.task);

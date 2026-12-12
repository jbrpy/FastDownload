import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Link2, Sparkles, Download, ShieldCheck, Layers3, Github } from 'lucide-react';
import type { Settings } from '../types';

export function AddDownload({ open, settings, onClose, onAdd }: {
  open: boolean;
  settings: Settings;
  onClose: () => void;
  onAdd: (urls: string[], filename: string) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [filename, setFilename] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const urls = useMemo(() => text.split(/\r?\n/).map((url) => url.trim()).filter(Boolean), [text]);
  const github = urls.some((url) => /github\.com|githubusercontent\.com/i.test(url));

  useEffect(() => {
    if (!open) return;
    setError('');
    const timer = setTimeout(() => inputRef.current?.focus(), 100);
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !submitting) onClose(); };
    window.addEventListener('keydown', keydown);
    return () => { clearTimeout(timer); window.removeEventListener('keydown', keydown); };
  }, [open, onClose, submitting]);

  if (!open) return null;
  const submit = async () => {
    if (!urls.length) { setError('请粘贴至少一个下载链接'); return; }
    if (urls.some((url) => !/^https?:\/\//i.test(url))) { setError('链接需要以 http:// 或 https:// 开头'); return; }
    setSubmitting(true);
    setError('');
    try {
      await onAdd(urls, urls.length === 1 ? filename.trim() : '');
      setText('');
      setFilename('');
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally { setSubmitting(false); }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) onClose(); }}>
      <section className="modal add-modal" role="dialog" aria-modal="true" aria-labelledby="add-title">
        <div className="modal-glow" />
        <header className="modal-header">
          <div className="modal-title-icon"><Link2 size={21} /></div>
          <div><h2 id="add-title">新建下载任务</h2><p>粘贴链接，剩下的交给极速引擎</p></div>
          <button className="icon-button" onClick={onClose} disabled={submitting}><X size={19} /></button>
        </header>
        <div className="modal-body">
          <label className="field-label">下载地址 <span>支持每行一个链接，批量添加</span></label>
          <div className={`url-input-wrap ${text ? 'has-value' : ''}`}>
            <textarea ref={inputRef} value={text} onChange={(event) => setText(event.target.value)} placeholder="https://github.com/user/repo/releases/download/..." rows={4} spellCheck={false} />
            <span className="input-scanline" />
          </div>
          {urls.length > 1 && <div className="batch-note"><Layers3 size={14} /> 已识别 {urls.length} 个链接，将按顺序加入队列</div>}
          {urls.length === 1 && <div className="field-group"><label className="field-label">自定义文件名 <span>可选，留空自动识别</span></label><input className="text-input" value={filename} onChange={(event) => setFilename(event.target.value)} placeholder="例如：project-release.zip" /></div>}
          <div className="engine-options">
            <div className="engine-option"><span className={`option-icon ${github ? 'github' : ''}`}>{github ? <Github size={18} /> : <Link2 size={18} />}</span><div><strong>{github ? 'GitHub 镜像智能调度' : '普通直连下载'}</strong><small>{!github ? '非 GitHub 地址不经过镜像，直接连接源站' : settings.mirrorMode === 'auto' ? '实测延迟与速度，自动选择最优线路' : '使用当前固定镜像线路'}</small></div><Sparkles size={16} className="option-spark" /></div>
            <div className="engine-option"><span className="option-icon"><Layers3 size={18} /></span><div><strong>最多 {settings.maxThreads} 个分片 · 32 路并发</strong><small>支持 HTTP Range、断点续传与完整性校验，限流时自动降速重试</small></div><ShieldCheck size={16} className="option-shield" /></div>
          </div>
          {error && <div className="form-error">{error}</div>}
        </div>
        <footer className="modal-footer"><button className="button secondary" onClick={onClose} disabled={submitting}>取消</button><button className="button primary glow-button" onClick={submit} disabled={submitting}>{submitting ? <><span className="spinner" /> 正在创建</> : <><Download size={17} /> 开始下载</>}</button></footer>
      </section>
    </div>
  );
}

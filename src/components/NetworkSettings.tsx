import { useMemo, useState } from 'react';
import {
  Activity, Bot, Check, CheckCircle2, ChevronRight, Gauge, Github, Globe2, Plus, RefreshCw, Rocket,
  Server, ShieldCheck, Signal, Trash2, Wifi, XCircle, Zap, Network, PlugZap,
} from 'lucide-react';
import type { Mirror, ProxyStrategy, Settings } from '../types';
import { formatSpeed, formatTime } from '../utils';

type Toast = (message: string, type?: 'success' | 'error' | 'info') => void;

function proxyTone(proxy: ProxyStrategy) {
  if (proxy.type === 'direct') return '直连';
  if (proxy.type === 'system') return '跟随 Windows 系统代理设置';
  return proxy.server;
}

function inferProxyType(server: string): 'http' | 'socks' | null {
  const value = server.trim();
  if (!value) return null;
  if (/^socks(4|5)?:\/\//i.test(value)) return 'socks';
  const match = value.match(/^([a-z0-9]+):\/\/(.+)$/i);
  if (match && !['http', 'https'].includes(match[1].toLowerCase())) return null;
  const rest = (match ? match[2] : value).replace(/\/+$/, '');
  if (!rest || rest.includes('/')) return null;
  const separator = rest.lastIndexOf(':');
  if (separator <= 0) return null;
  const port = Number(rest.slice(separator + 1));
  return port >= 1 && port <= 65535 ? 'http' : null;
}

export function NetworkSettings({ settings, testing, onTest, onUpdate, onToast }: {
  settings: Settings;
  testing: boolean;
  onTest: (url: string) => Promise<void>;
  onUpdate: (patch: Partial<Settings>) => Promise<void>;
  onToast: Toast;
}) {
  const [testUrl, setTestUrl] = useState(settings.defaultTestUrl);
  const [addingMirror, setAddingMirror] = useState(false);
  const [mirrorName, setMirrorName] = useState('');
  const [mirrorPrefix, setMirrorPrefix] = useState('');
  const [addingProxy, setAddingProxy] = useState(false);
  const [proxyName, setProxyName] = useState('');
  const [proxyServer, setProxyServer] = useState('');

  const results = settings.mirrorResults || {};
  const sortedMirrors = useMemo(
    () => [...settings.mirrors].sort((a, b) => (results[b.id]?.score || 0) - (results[a.id]?.score || 0)),
    [settings.mirrors, results],
  );
  const best = [...Object.values(results)].filter((result) => result.ok).sort((a, b) => b.score - a.score)[0];
  const maxSpeed = Math.max(...Object.values(results).map((result) => result.speed || 0), 1);
  const selectedMirror = settings.mirrors.find((mirror) => mirror.id === settings.selectedMirror);
  const selectedProxy = settings.proxies.find((proxy) => proxy.id === settings.selectedProxy);

  const addMirror = async () => {
    if (!mirrorName.trim() || !/^https?:\/\//.test(mirrorPrefix.trim())) {
      onToast('请输入镜像名称和有效的 HTTP(S) 前缀', 'error');
      return;
    }
    const mirror: Mirror = {
      id: `custom-${Date.now()}`,
      name: mirrorName.trim().slice(0, 24),
      prefix: mirrorPrefix.trim(),
      enabled: true,
    };
    await onUpdate({ mirrors: [...settings.mirrors, mirror] });
    setMirrorName('');
    setMirrorPrefix('');
    setAddingMirror(false);
    onToast('镜像策略已添加', 'success');
  };

  const addProxy = async () => {
    if (!proxyName.trim()) {
      onToast('请给代理策略起一个名称', 'error');
      return;
    }
    const type = inferProxyType(proxyServer);
    if (!type) {
      onToast('请输入 host:port 或 http://host:port / socks5://host:port', 'error');
      return;
    }
    const proxy: ProxyStrategy = {
      id: `proxy-${Date.now()}`,
      name: proxyName.trim().slice(0, 24),
      type,
      server: proxyServer.trim(),
      enabled: true,
    };
    await onUpdate({ proxies: [...settings.proxies, proxy] });
    setProxyName('');
    setProxyServer('');
    setAddingProxy(false);
    onToast('代理策略已添加，可在上方选择使用', 'success');
  };

  const updateProxy = (id: string, patch: Partial<ProxyStrategy>) => onUpdate({
    proxies: settings.proxies.map((proxy) => proxy.id === id ? { ...proxy, ...patch } : proxy),
  });

  return (
    <>
      <section className="settings-section network-section">
        <div className="settings-section-heading"><h2>代理策略</h2><p>代理同时作用于镜像测速与实际下载，包括浏览器扩展发起的任务。</p></div>
        <div className="mirror-mode-grid compact-modes">
          <button className={`mode-card ${settings.proxyMode === 'auto' ? 'selected' : ''}`} onClick={() => onUpdate({ proxyMode: 'auto' })}>
            <span className="mode-icon auto"><PlugZap size={23} /></span>
            <div><strong>自动 <em>推荐</em></strong><p>跟随 Windows 系统代理；系统未配置代理时直连。</p></div>
            <span className="radio-check">{settings.proxyMode === 'auto' && <Check size={13} />}</span>
            <i className="mode-card-glow" />
          </button>
          <button className={`mode-card ${settings.proxyMode === 'fixed' ? 'selected' : ''}`} onClick={() => onUpdate({ proxyMode: 'fixed' })}>
            <span className="mode-icon fixed"><Network size={23} /></span>
            <div><strong>固定策略</strong><p>始终使用下方选中的代理或直连策略。</p></div>
            <span className="radio-check">{settings.proxyMode === 'fixed' && <Check size={13} />}</span>
            <i className="mode-card-glow" />
          </button>
        </div>
        <div className="status-line"><span className={`status-dot ${settings.proxyMode === 'fixed' ? 'fixed' : 'auto'}`} /><strong>当前生效：{settings.proxyMode === 'auto' ? '自动（跟随系统代理）' : selectedProxy ? selectedProxy.name : '未选择策略'}</strong>{settings.proxyMode === 'fixed' && selectedProxy && selectedProxy.type !== 'system' && selectedProxy.type !== 'direct' && <small>{selectedProxy.server}</small>}</div>
        <div className="strategy-list">
          {settings.proxies.map((proxy) => (
            <div key={proxy.id} className={`strategy-row ${settings.selectedProxy === proxy.id ? 'selected' : ''} ${!proxy.enabled ? 'disabled' : ''}`}>
              <span className="strategy-icon">{proxy.type === 'direct' ? <Globe2 size={18} /> : proxy.type === 'system' ? <ShieldCheck size={18} /> : <Server size={18} />}</span>
              <div className="strategy-copy"><strong>{proxy.name}{proxy.builtin && <em>内置</em>}</strong><small>{proxyTone(proxy)}</small></div>
              <span className={`strategy-badge ${proxy.type}`}>{proxy.type === 'socks' ? 'SOCKS' : proxy.type === 'http' ? 'HTTP' : proxy.type === 'system' ? 'SYSTEM' : 'DIRECT'}</span>
              <div className="strategy-actions">
                <button disabled={!proxy.enabled} className={`use-button ${settings.selectedProxy === proxy.id ? 'active' : ''}`} onClick={() => onUpdate({ selectedProxy: proxy.id, proxyMode: 'fixed' })}>{settings.selectedProxy === proxy.id ? <><Check size={13} /> 当前策略</> : <>使用 <ChevronRight size={13} /></>}</button>
                <button className={`mirror-toggle ${proxy.enabled ? 'on' : ''}`} title={proxy.enabled ? '停用策略' : '启用策略'} onClick={() => updateProxy(proxy.id, { enabled: !proxy.enabled })}><i /></button>
                {!proxy.builtin && <button className="mini-delete" title="删除策略" onClick={() => onUpdate({
                  proxies: settings.proxies.filter((item) => item.id !== proxy.id),
                  ...(settings.selectedProxy === proxy.id ? { selectedProxy: 'system' } : {}),
                })}><Trash2 size={13} /></button>}
              </div>
            </div>
          ))}
        </div>
        {addingProxy ? <div className="add-mirror-form proxy-form">
          <input className="text-input" value={proxyName} onChange={(event) => setProxyName(event.target.value)} placeholder="策略名称，如 公司代理" />
          <input className="text-input" value={proxyServer} onChange={(event) => setProxyServer(event.target.value)} placeholder="http://127.0.0.1:7890 或 socks5://127.0.0.1:1080" />
          <button className="button primary small" onClick={addProxy}>保存</button>
          <button className="icon-button" onClick={() => setAddingProxy(false)}><XCircle size={17} /></button>
        </div> : <div className="strategy-footer"><button className="button secondary small" onClick={() => setAddingProxy(true)}><Plus size={15} /> 添加代理策略</button><span>支持 HTTP / HTTPS / SOCKS5，保存后点“使用”即生效。</span></div>}
      </section>

      <section className="settings-section network-section">
        <div className="settings-section-heading"><h2>GitHub 镜像</h2><p>内置的 GitHub 加速策略，只对 github.com 链接生效；非 GitHub 链接始终直连。</p></div>
        <div className="mirror-mode-grid compact-modes">
          <button className={`mode-card ${settings.mirrorMode === 'auto' ? 'selected' : ''}`} onClick={() => onUpdate({ mirrorMode: 'auto' })}><span className="mode-icon auto"><Bot size={23} /></span><div><strong>智能选择 <em>推荐</em></strong><p>测速后自动使用延迟低、吞吐高的镜像。</p></div><span className="radio-check">{settings.mirrorMode === 'auto' && <Check size={13} />}</span><i className="mode-card-glow" /></button>
          <button className={`mode-card ${settings.mirrorMode === 'fixed' ? 'selected' : ''}`} onClick={() => onUpdate({ mirrorMode: 'fixed' })}><span className="mode-icon fixed"><Server size={23} /></span><div><strong>固定线路</strong><p>始终使用指定镜像，适合网络环境固定。</p></div><span className="radio-check">{settings.mirrorMode === 'fixed' && <Check size={13} />}</span><i className="mode-card-glow" /></button>
        </div>
        <div className="network-test-panel">
          <div className="speedtest-form"><div className="speedtest-icon"><Github size={22} /></div><label><span>测速文件地址</span><input value={testUrl} onChange={(event) => setTestUrl(event.target.value)} placeholder="输入 GitHub 文件地址进行实测" /></label><button className="button primary" disabled={testing} onClick={() => onTest(testUrl)}>{testing ? <><span className="spinner" /> 测速中</> : <><Gauge size={17} /> 开始测速</>}</button></div>
          {testing && <div className="testing-strip"><span /><p><Activity size={13} /> 正在并行探测镜像，下载少量数据计算实际吞吐…</p></div>}
          {!testing && <div className="network-test-meta"><span><Wifi size={13} /> {Object.values(results).filter((result) => result.ok).length || 0} 条线路可用</span><span>{settings.lastMirrorTestAt ? `上次测速 ${formatTime(settings.lastMirrorTestAt)}` : '尚未测速'}</span></div>}
        </div>
        {best && <section className="best-route"><div className="best-route-icon"><Rocket size={24} /></div><div><span>当前最优线路</span><strong>{best.name}</strong><small>{settings.mirrorMode === 'auto' ? '新任务将自动走这条高速线路' : `固定模式当前使用 ${selectedMirror?.name || '未选择'}`}</small></div><div className="best-route-metric"><span>实测速度</span><strong>{formatSpeed(best.speed)}</strong></div><div className="best-route-metric"><span>响应延迟</span><strong>{best.latency}<em> ms</em></strong></div><Zap className="best-route-watermark" size={74} /></section>}
        <div className="section-title"><div><h2>线路对比</h2><span>{settings.mirrors.length} 个镜像节点</span></div><button className="button secondary small" onClick={() => setAddingMirror(!addingMirror)}><Plus size={15} /> 添加镜像</button></div>
        {addingMirror && <div className="add-mirror-form"><input className="text-input" value={mirrorName} onChange={(event) => setMirrorName(event.target.value)} placeholder="镜像名称" /><input className="text-input" value={mirrorPrefix} onChange={(event) => setMirrorPrefix(event.target.value)} placeholder="https://mirror.example.com/ 或包含 {url}" /><button className="button primary small" onClick={addMirror}>保存</button><button className="icon-button" onClick={() => setAddingMirror(false)}><XCircle size={17} /></button></div>}
        <div className="mirror-table-wrap network-table"><div className="mirror-table-header"><span>线路 / 节点</span><span>状态</span><span>延迟</span><span>实测速度</span><span>速度对比</span><span>使用线路</span></div>
          <div className="mirror-list">{sortedMirrors.map((mirror, index) => {
            const result = results[mirror.id];
            const isBest = best?.id === mirror.id;
            return <div className={`mirror-row ${settings.selectedMirror === mirror.id ? 'selected' : ''} ${!mirror.enabled ? 'disabled' : ''}`} key={mirror.id} style={{ '--delay': `${index * 45}ms` } as React.CSSProperties}>
              <div className="mirror-name"><span className={`mirror-logo ${mirror.id === 'direct' ? 'direct' : ''}`}>{mirror.id === 'direct' ? <Globe2 size={19} /> : <Server size={19} />}</span><div><strong>{mirror.name}{isBest && <em><Zap size={10} /> 最快</em>}</strong><small title={mirror.prefix}>{mirror.prefix || '原始 GitHub 服务器'}</small></div></div>
              <div>{result ? <span className={`mirror-health ${result.ok ? 'ok' : 'bad'}`}>{result.ok ? <CheckCircle2 size={13} /> : <XCircle size={13} />}{result.ok ? '可用' : '失败'}</span> : <span className="mirror-health unknown"><Signal size={13} /> 未测速</span>}</div>
              <div className="latency-value">{result?.ok ? <><i className={result.latency < 500 ? 'good' : 'normal'} />{result.latency} ms</> : '—'}</div>
              <div className="mirror-speed">{result?.ok ? formatSpeed(result.speed) : <span title={result?.error}>{result?.error || '—'}</span>}</div>
              <div className="speed-comparison"><div><span style={{ width: `${result?.ok ? Math.max(3, result.speed / maxSpeed * 100) : 0}%` }} /></div><small>{result?.supportsRange ? 'RANGE' : result?.ok ? '兼容' : ''}</small></div>
              <div className="mirror-use"><button disabled={!mirror.enabled} className={`use-button ${settings.selectedMirror === mirror.id ? 'active' : ''}`} onClick={() => onUpdate({ selectedMirror: mirror.id, mirrorMode: 'fixed' })}>{settings.selectedMirror === mirror.id ? <><Check size={13} /> 当前线路</> : <>使用 <ChevronRight size={13} /></>}</button><button className={`mirror-toggle ${mirror.enabled ? 'on' : ''}`} title={mirror.enabled ? '停用镜像' : '启用镜像'} onClick={() => onUpdate({ mirrors: settings.mirrors.map((item) => item.id === mirror.id ? { ...item, enabled: !item.enabled } : item) })}><i /></button>{!mirror.builtin && <button className="mini-delete" onClick={() => onUpdate({ mirrors: settings.mirrors.filter((item) => item.id !== mirror.id) })}><Trash2 size={13} /></button>}</div>
            </div>;
          })}</div>
        </div>
        <div className="mirror-note"><RefreshCw size={13} /><span>测速仅下载少量采样数据；真实速度会受运营商、时间段及 GitHub 文件类型影响。</span></div>
      </section>
    </>
  );
}

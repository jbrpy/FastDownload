import { useEffect, useState } from 'react';
import { Bell, Check, ChevronRight, Copy, Download, FolderOpen, Gauge, HardDrive, Info, Layers3, MonitorUp, Network, Palette, Puzzle, Settings2, ShieldCheck, SlidersHorizontal, Sparkles, Zap } from 'lucide-react';
import type { Settings } from '../types';
import { NetworkSettings } from '../components/NetworkSettings';

type Tab = 'general' | 'network' | 'performance' | 'appearance' | 'extension';

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: () => void; label?: string }) {
  return <button type="button" aria-label={label} className={`toggle ${checked ? 'on' : ''}`} onClick={onChange}><i /></button>;
}

function SettingRow({ icon: Icon, title, description, children }: { icon: React.ComponentType<{ size?: number }>; title: string; description: string; children: React.ReactNode }) {
  return <div className="setting-row"><span className="setting-row-icon"><Icon size={19} /></span><div className="setting-copy"><strong>{title}</strong><p>{description}</p></div><div className="setting-control">{children}</div></div>;
}

export function SettingsPage({ settings, version, testing, onTest, onUpdate, onBrowse, onOpenExtension, onToast }: {
  settings: Settings;
  version: string;
  testing: boolean;
  onTest: (url: string) => Promise<void>;
  onUpdate: (patch: Partial<Settings>) => Promise<void>;
  onBrowse: () => Promise<void>;
  onOpenExtension: () => Promise<void>;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [tab, setTab] = useState<Tab>('general');
  const [port, setPort] = useState(String(settings.bridgePort));
  useEffect(() => setPort(String(settings.bridgePort)), [settings.bridgePort]);
  const tabs = [{ id: 'general' as const, label: '常规设置', icon: Settings2 }, { id: 'network' as const, label: '代理与镜像', icon: Network }, { id: 'performance' as const, label: '下载性能', icon: Gauge }, { id: 'appearance' as const, label: '外观与动效', icon: Palette }, { id: 'extension' as const, label: '浏览器扩展', icon: Puzzle }];
  const copy = async (value: string, message: string) => {
    try { await navigator.clipboard.writeText(value); onToast(message, 'success'); }
    catch { onToast('复制失败，请手动复制', 'error'); }
  };
  return (
    <div className="page settings-page">
      <div className="page-heading"><div><div className="eyebrow"><span /> PREFERENCES</div><h1>偏好设置</h1><p>调整下载引擎、代理与镜像策略，让它更适合你的网络环境。</p></div><div className="version-badge"><Zap size={14} /> FastDownload <span>v{version}</span></div></div>
      <div className="settings-layout">
        <nav className="settings-tabs">{tabs.map(({ id, label, icon: Icon }) => <button className={tab === id ? 'active' : ''} onClick={() => setTab(id)} key={id}><Icon size={17} /><span>{label}</span><ChevronRight size={14} /></button>)}<div className="settings-tip"><Sparkles size={18} /><strong>为速度而生</strong><p>所有设置会即时保存，下载任务不受影响。</p></div></nav>
        <div className="settings-content" key={tab}>
          {tab === 'general' && <>
            <section className="settings-section"><div className="settings-section-heading"><h2>常规设置</h2><p>管理文件保存位置与应用行为。</p></div>
              <div className="setting-row path-row"><span className="setting-row-icon"><FolderOpen size={19} /></span><div className="setting-copy"><strong>默认下载目录</strong><p>新任务将保存到此目录，临时分片位于 .fastdownload 文件夹。</p><div className="path-value" title={settings.downloadPath}><HardDrive size={13} />{settings.downloadPath}</div></div><div className="setting-control"><button className="button secondary small" onClick={onBrowse}>更改目录</button></div></div>
              <SettingRow icon={Download} title="同时下载任务数" description="每个任务都可以使用独立的线程池，建议保持 1–2 个。"><select className="select-input" value={settings.concurrentTasks} onChange={(event) => onUpdate({ concurrentTasks: Number(event.target.value) })}>{[1, 2, 3, 4, 5].map((value) => <option value={value} key={value}>{value} 个任务</option>)}</select></SettingRow>
              <SettingRow icon={Bell} title="下载完成通知" description="下载完成或发生错误时显示 Windows 系统通知。"><Toggle checked={settings.notifications} onChange={() => onUpdate({ notifications: !settings.notifications })} label="下载通知" /></SettingRow>
              <SettingRow icon={MonitorUp} title="开机自动启动" description="登录 Windows 后自动启动 FastDownload。"><Toggle checked={settings.autoStart} onChange={() => onUpdate({ autoStart: !settings.autoStart })} label="开机启动" /></SettingRow>
            </section>
            <section className="settings-section compact"><div className="settings-section-heading"><h2>数据与隐私</h2><p>任务记录与设置均仅保存在本机。</p></div><div className="privacy-note"><ShieldCheck size={20} /><div><strong>本地优先，不上传下载记录</strong><p>浏览器桥接仅监听 127.0.0.1，并验证浏览器扩展来源或本机凭据。</p></div></div></section>
          </>}
          {tab === 'network' && <NetworkSettings settings={settings} testing={testing} onTest={onTest} onUpdate={onUpdate} onToast={onToast} />}
          {tab === 'performance' && <>
            <section className="settings-section"><div className="settings-section-heading"><h2>多线程引擎</h2><p>分片决定断点粒度，并发连接才决定同时跑多少路；越高不一定越快。</p></div>
              <div className="thread-setting"><div className="thread-setting-title"><span className="setting-row-icon"><Layers3 size={19} /></span><div><strong>单任务最大分片数</strong><p>支持 1–256 个分片；分片只影响断点粒度，不直接决定并发数。</p></div><div className="thread-number"><input type="number" min="1" max="256" value={settings.maxThreads} onChange={(event) => onUpdate({ maxThreads: Math.max(1, Math.min(256, Number(event.target.value))) })} /><span>分片</span></div></div><input className="thread-slider" type="range" min="1" max="256" value={settings.maxThreads} onChange={(event) => onUpdate({ maxThreads: Number(event.target.value) })} style={{ '--range-progress': `${(settings.maxThreads - 1) / 255 * 100}%` } as React.CSSProperties} /><div className="slider-labels"><span>1</span><button onClick={() => onUpdate({ maxThreads: 32 })}>32</button><button onClick={() => onUpdate({ maxThreads: 64 })}>64</button><button onClick={() => onUpdate({ maxThreads: 128 })}>128</button><span className={settings.maxThreads === 256 ? 'active' : ''}>256 MAX</span></div></div>
              <div className="thread-setting"><div className="thread-setting-title"><span className="setting-row-icon"><Gauge size={19} /></span><div><strong>同时并发连接数</strong><p>同一时间最多打开多少条连接；镜像限流时会自动减半，恢复后逐条加回。</p></div><div className="thread-number"><input type="number" min="4" max="64" value={settings.maxConnections} onChange={(event) => onUpdate({ maxConnections: Math.max(4, Math.min(64, Number(event.target.value))) })} /><span>并发</span></div></div><input className="thread-slider" type="range" min="4" max="64" value={settings.maxConnections} onChange={(event) => onUpdate({ maxConnections: Number(event.target.value) })} style={{ '--range-progress': `${(settings.maxConnections - 4) / 60 * 100}%` } as React.CSSProperties} /><div className="slider-labels"><span>4</span><button onClick={() => onUpdate({ maxConnections: 16 })}>16</button><button onClick={() => onUpdate({ maxConnections: 32 })}>32</button><button onClick={() => onUpdate({ maxConnections: 48 })}>48</button><span className={settings.maxConnections === 64 ? 'active' : ''}>64 MAX</span></div></div>
              <SettingRow icon={Layers3} title="最小分片大小" description="调小可让较小文件使用更多连接，调大可减少请求开销。"><select className="select-input" value={settings.minChunkSize} onChange={(event) => onUpdate({ minChunkSize: Number(event.target.value) })}><option value={65536}>64 KB · 极限并发</option><option value={262144}>256 KB</option><option value={1048576}>1 MB · 推荐</option><option value={4194304}>4 MB</option><option value={16777216}>16 MB</option></select></SettingRow>
              <SettingRow icon={Gauge} title="镜像测速采样大小" description="采样越大结果越稳定，但测速所需时间和流量也会增加。"><select className="select-input" value={settings.speedTestBytes} onChange={(event) => onUpdate({ speedTestBytes: Number(event.target.value) })}><option value={65536}>64 KB · 快速</option><option value={131072}>128 KB · 推荐</option><option value={262144}>256 KB</option><option value={524288}>512 KB · 精确</option></select></SettingRow>
              <SettingRow icon={ShieldCheck} title="完成后 SHA-256 校验" description="计算文件哈希以验证写入完整性，大文件会额外读取一次磁盘。"><Toggle checked={settings.verifyChecksum} onChange={() => onUpdate({ verifyChecksum: !settings.verifyChecksum })} label="文件校验" /></SettingRow>
            </section><div className="performance-warning"><Info size={17} /><span>分片数决定断点粒度，并发连接数决定同时跑几路。部分服务器会限速或拒绝高并发，遇到 HTTP 429 时程序会自动降速，也可以把并发调到 16 路。</span></div>
          </>}
          {tab === 'appearance' && <>
            <section className="settings-section"><div className="settings-section-heading"><h2>界面主题</h2><p>选择适合你的色彩与视觉风格。</p></div><div className="theme-grid"><button className={`theme-card dark ${settings.theme === 'dark' ? 'selected' : ''}`} onClick={() => onUpdate({ theme: 'dark' })}><div className="theme-preview"><span /><i /><i /><i /></div><strong>暗夜星云</strong>{settings.theme === 'dark' && <Check size={15} />}</button><button className={`theme-card light ${settings.theme === 'light' ? 'selected' : ''}`} onClick={() => onUpdate({ theme: 'light' })}><div className="theme-preview"><span /><i /><i /><i /></div><strong>晨曦微光</strong>{settings.theme === 'light' && <Check size={15} />}</button></div><div className="accent-setting"><strong>主题强调色</strong><div>{[{ id: 'violet', color: '#8b7cff', label: '星云紫' }, { id: 'cyan', color: '#27c7e8', label: '极光青' }, { id: 'blue', color: '#4b8dff', label: '深空蓝' }, { id: 'green', color: '#42d69b', label: '脉冲绿' }, { id: 'orange', color: '#ff9b5e', label: '落日橙' }].map((accent) => <button key={accent.id} title={accent.label} className={settings.accent === accent.id ? 'selected' : ''} style={{ '--swatch': accent.color } as React.CSSProperties} onClick={() => onUpdate({ accent: accent.id })}><i />{settings.accent === accent.id && <Check size={12} />}</button>)}</div></div></section>
            <section className="settings-section"><div className="settings-section-heading"><h2>视觉动效</h2><p>低性能设备可关闭特效以获得更轻量的体验。</p></div><SettingRow icon={Sparkles} title="界面过渡动效" description="启用页面切换、卡片入场、按钮反馈与进度流光效果。"><Toggle checked={settings.animations} onChange={() => onUpdate({ animations: !settings.animations })} label="界面动效" /></SettingRow><SettingRow icon={Sparkles} title="粒子星轨背景" description="在主界面背景绘制缓慢运动的粒子与星轨连线。"><Toggle checked={settings.particles} onChange={() => onUpdate({ particles: !settings.particles })} label="粒子背景" /></SettingRow><SettingRow icon={SlidersHorizontal} title="降低透明效果" description="使用实心面板替代毛玻璃，减少 GPU 合成开销。"><Toggle checked={settings.reduceTransparency} onChange={() => onUpdate({ reduceTransparency: !settings.reduceTransparency })} label="降低透明" /></SettingRow></section>
          </>}
          {tab === 'extension' && <>
            <section className="settings-section extension-settings"><div className="extension-hero"><span><Puzzle size={28} /></span><div><h2>浏览器下载接管</h2><p>免配对配置；应用未运行时，原生主机会自动启动并添加下载。</p></div><Toggle checked={settings.bridgeEnabled} onChange={() => onUpdate({ bridgeEnabled: !settings.bridgeEnabled })} label="浏览器桥接" /></div><div className="bridge-status-card"><div className={`bridge-status-dot ${settings.bridgeEnabled ? 'online' : ''}`}><i /></div><div><strong>{settings.bridgeEnabled ? '免配置自动连接已启用' : '浏览器桥接已关闭'}</strong><p>原生通信 · http://127.0.0.1:{settings.bridgePort}</p></div><button className="button secondary small" onClick={() => copy(`http://127.0.0.1:${settings.bridgePort}`, '服务地址已复制')}><Copy size={14} /> 复制地址</button></div><SettingRow icon={ShieldCheck} title="原生通信主机" description="应用启动时自动注册；浏览器点击下载后可直接唤醒 FastDownload。"><Check size={19} color="var(--green)" /></SettingRow><SettingRow icon={Zap} title="系统协议备用唤醒" description="原生主机不可用时使用 fastdownload:// 协议请求系统打开应用。"><Check size={19} color="var(--green)" /></SettingRow><SettingRow icon={Settings2} title="桥接端口（高级）" description="默认 17683，通常无需修改；修改后原生主机会自动同步。"><input className="port-input" value={port} onChange={(event) => setPort(event.target.value.replace(/\D/g, ''))} onBlur={() => { const value = Number(port); if (value >= 1024 && value <= 65535) onUpdate({ bridgePort: value }); else { setPort(String(settings.bridgePort)); onToast('端口范围应为 1024–65535', 'error'); } }} /></SettingRow></section>
            <section className="settings-section install-section"><div className="settings-section-heading"><h2>安装浏览器扩展</h2><p>无需令牌、无需手动配对，也不需要打包成 CRX。</p></div><ol className="install-steps"><li><span>1</span><div><strong>打开扩展目录</strong><p>点击右侧按钮，找到随应用提供的 extension 文件夹。</p></div><button className="button secondary small" onClick={onOpenExtension}><FolderOpen size={14} /> 打开目录</button></li><li><span>2</span><div><strong>加载已解压的扩展程序</strong><p>在 edge://extensions 开启“开发人员模式”，选择 extension 文件夹。</p></div></li><li><span>3</span><div><strong>直接开始下载</strong><p>扩展默认开启接管；桌面端未运行时会自动启动并添加任务。</p></div></li></ol></section>
          </>}
        </div>
      </div>
    </div>
  );
}

const HOST = 'com.fastdownload.native_host';
const DEFAULTS = {
  enabled: true,
  endpoint: 'http://127.0.0.1:17683',
  token: '',
  minSize: 0,
  skipExtensions: ['crx', 'xpi'],
  showNotifications: true,
};
const handled = new Map();

async function settings() {
  return { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) };
}

async function request(config, path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (config.token) headers.Authorization = `Bearer ${config.token}`;
    const response = await fetch(`${config.endpoint.replace(/\/$/, '')}${path}`, {
      ...options,
      signal: controller.signal,
      headers,
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
  } finally { clearTimeout(timer); }
}

function nativeMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendNativeMessage(HOST, message, (response) => {
      if (chrome.runtime.lastError) {
        const error = new Error(chrome.runtime.lastError.message);
        error.nativeUnavailable = true;
        reject(error);
        return;
      }
      if (!response?.ok) {
        const error = new Error(response?.error || '原生主机未返回有效响应');
        error.nativeResponse = true;
        reject(error);
        return;
      }
      resolve(response);
    });
  });
}

function notify(title, message) {
  chrome.notifications.create({ type: 'basic', iconUrl: 'icons/icon128.png', title, message: String(message || '').slice(0, 180) });
}

async function protocolFallback(url, config) {
  const protocol = `fastdownload://add?url=${encodeURIComponent(url)}`;
  const tab = await chrome.tabs.create({ url: protocol, active: false });
  if (tab?.id) setTimeout(() => chrome.tabs.remove(tab.id).catch(() => {}), 5000);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    try {
      const state = await request(config, '/tasks');
      const task = state.tasks.find((item) => item.url === url);
      if (task) return { ok: true, launched: true, task };
    } catch { /* keep waiting while the desktop app starts */ }
  }
  return {
    ok: true,
    launched: true,
    requiresConfirmation: true,
    task: { filename: '下载任务' },
  };
}

async function sendDownload(url, filename = '', referrer = '') {
  const config = await settings();
  let nativeError;
  try {
    return await nativeMessage({ action: 'add', url, filename, referrer });
  } catch (error) {
    nativeError = error;
    if (error.nativeResponse) throw error;
  }
  try {
    return await request(config, '/tasks', {
      method: 'POST',
      body: JSON.stringify({ url, filename, referrer, source: 'browser' }),
    });
  } catch (localError) {
    if (nativeError?.nativeUnavailable) {
      try { return await protocolFallback(url, config); }
      catch { throw new Error(`无法启动桌面端：${localError.message}`); }
    }
    throw localError;
  }
}

async function health() {
  const config = await settings();
  try {
    const result = await request(config, '/health');
    return { ...result, appRunning: true };
  } catch (localError) {
    try {
      const result = await nativeMessage({ action: 'health' });
      return { ...result, ok: true, ready: true, appRunning: false };
    } catch (nativeError) {
      return {
        ok: false,
        protocolReady: true,
        appRunning: false,
        error: `桌面端未运行；下载时将请求启动（${nativeError.message || localError.message}）`,
      };
    }
  }
}

function takeoverUrl(item) {
  const original = item.url || '';
  const final = item.finalUrl || '';
  const canonicalRelease = /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//i.test(original);
  const signedAsset = /^https:\/\/release-assets\.githubusercontent\.com\//i.test(final);
  if (canonicalRelease && signedAsset) return original;
  return final || original;
}

async function takeover(item) {
  if (!item || handled.get(item.id) === item.url) return;
  const config = await settings();
  const url = takeoverUrl(item);
  if (!config.enabled || !/^https?:\/\//i.test(url || '')) return;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(url)) return;
  if (item.fileSize > 0 && item.fileSize < config.minSize) return;
  let pathname = url.toLowerCase();
  try { pathname = new URL(url).pathname.toLowerCase(); } catch { /* use original URL */ }
  if (config.skipExtensions.some((value) => pathname.endsWith(`.${value.toLowerCase()}`))) return;
  handled.set(item.id, url);
  setTimeout(() => handled.delete(item.id), 90000);
  try {
    const result = await sendDownload(url, '', item.referrer || '');
    if (result.requiresConfirmation) {
      if (config.showNotifications) notify('请确认启动 FastDownload', '系统对话框中允许打开应用；浏览器原下载暂时保留');
      return;
    }
    await chrome.downloads.cancel(item.id);
    await chrome.downloads.erase({ id: item.id });
    chrome.action.setBadgeText({ text: '↓' });
    chrome.action.setBadgeBackgroundColor({ color: '#8b7cff' });
    setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2500);
    if (config.showNotifications) notify(result.launched ? '桌面端已启动并接收下载' : '已交给 FastDownload', result.task?.filename || url);
  } catch (error) {
    if (config.showNotifications) notify('FastDownload 接管失败', `${error.message}；已保留浏览器下载`);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.set({ enabled: true });
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'fastdownload-link', title: '使用 FastDownload 下载链接', contexts: ['link'] });
    chrome.contextMenus.create({ id: 'fastdownload-page', title: '使用 FastDownload 下载此页面地址', contexts: ['page'] });
  });
});
chrome.downloads.onCreated.addListener(takeover);
chrome.contextMenus.onClicked.addListener(async (info) => {
  const url = info.linkUrl || info.pageUrl;
  if (!url) return;
  try {
    const result = await sendDownload(url);
    notify(result.requiresConfirmation ? '请允许打开 FastDownload' : '任务已发送', result.task?.filename || url);
  } catch (error) { notify('发送失败', error.message); }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const run = async () => {
    const config = await settings();
    if (message.type === 'health') return health();
    if (message.type === 'tasks') return request(config, '/tasks');
    if (message.type === 'send') return sendDownload(message.url, message.filename, message.referrer);
    if (message.type === 'save') { await chrome.storage.local.set(message.settings); return { ok: true }; }
    if (message.type === 'getSettings') return { ok: true, settings: config };
    throw new Error('未知操作');
  };
  run().then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message }));
  return true;
});

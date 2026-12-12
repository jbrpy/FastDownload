const { app, BrowserWindow, ipcMain, dialog, shell, Notification, net, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { Store } = require('./store.cjs');
const { MirrorManager } = require('./mirrors.cjs');
const { DownloadManager } = require('./downloader.cjs');
const { LocalBridge } = require('./bridge.cjs');
const { applyProxy } = require('./proxy.cjs');
const { isHttpUrl } = require('./utils.cjs');
const { registerIntegration, refreshNativeConfig, downloadFromArgv } = require('./native-integration.cjs');

let mainWindow;
let store;
let mirrors;
let downloads;
let bridge;
const appFetch = (input, init) => net.fetch(input, init);
// Startup phase log: when someone reports "启动很慢", this file shows whether the
// time went into window creation, first paint or the disk.
const bootStartedAt = Date.now();
function markStartup(phase) {
  try {
    const file = path.join(app.getPath('userData'), 'startup.log');
    const line = `${new Date().toISOString()} +${Date.now() - bootStartedAt}ms ${phase}\n`;
    fs.appendFileSync(file, line);
    const size = fs.statSync(file).size;
    if (size > 8192) fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split('\n').slice(-8).join('\n'));
  } catch { /* diagnostics only */ }
}
// Trim Chromium's background services that this app never uses. This removes
// several utility processes and their private memory without changing UI.
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('disable-sync');
app.commandLine.appendSwitch('no-service-autorun');
app.commandLine.appendSwitch('disable-features', 'MediaRouter,OptimizationHints');
const gotLock = app.requestSingleInstanceLock();
const initialDownload = gotLock ? downloadFromArgv(process.argv) : '';
// A second launch must hand its URL to the running window and then die at once.
// app.quit() this early leaves a window-less process behind, which keeps the
// single-instance lock and makes every later launch look like "打不开".
if (!gotLock) app.exit(0);

async function syncProxy(patch = {}) {
  if (!store) return;
  try {
    const config = await applyProxy(store.getSettings(), session.defaultSession);
    if ('proxyMode' in patch || 'selectedProxy' in patch || 'proxies' in patch) {
      console.log('Proxy applied:', JSON.stringify(config));
    }
  } catch (error) {
    console.error('Proxy apply failed:', error.message);
  }
}

function focusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (app.isReady()) { createWindow(); }
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
  markStartup('focus from second instance');
}

function addBrowserDownload(url) {
  if (!downloads || !url) return Promise.resolve(null);
  focusWindow();
  return downloads.add(url, { source: 'browser' }).catch((error) => {
    notify('无法添加浏览器下载', error.message);
    throw error;
  });
}

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function notify(title, body) {
  if (!store.getSettings().notifications || !Notification.isSupported()) return;
  const notification = new Notification({ title, body, silent: true });
  notification.on('click', () => { mainWindow?.show(); mainWindow?.focus(); });
  notification.show();
}

function extensionPath() {
  return app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(app.getAppPath(), 'extension');
}

function registerIpc() {
  ipcMain.handle('state:get', () => ({ tasks: downloads.list(), settings: store.getSettings(), version: app.getVersion() }));
  ipcMain.handle('tasks:add', (_event, input) => downloads.add(input.url, input.options || {}));
  ipcMain.handle('tasks:pause-all', () => downloads.pauseAll());
  ipcMain.handle('tasks:resume-all', () => downloads.resumeAll());
  ipcMain.handle('tasks:clear-finished', () => downloads.clearFinished());
  ipcMain.handle('task:pause', (_event, taskId) => downloads.pause(taskId));
  ipcMain.handle('task:resume', (_event, taskId) => downloads.resume(taskId));
  ipcMain.handle('task:cancel', (_event, taskId, deletePartial) => downloads.cancel(taskId, deletePartial));
  ipcMain.handle('task:remove', (_event, taskId, deleteFile) => downloads.remove(taskId, deleteFile));
  ipcMain.handle('task:open', async (_event, taskId) => {
    const task = downloads.get(taskId);
    if (!task?.path) throw new Error('文件尚未下载完成');
    return shell.openPath(task.path);
  });
  ipcMain.handle('task:show', async (_event, taskId) => {
    const task = downloads.get(taskId);
    const target = task?.path || task?.tempPath;
    if (!target || !fs.existsSync(target)) throw new Error('文件当前不存在');
    shell.showItemInFolder(target);
    return true;
  });
  ipcMain.handle('dialog:directory', async () => {
    const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] });
    return result.canceled ? '' : result.filePaths[0];
  });
  ipcMain.handle('settings:update', async (_event, patch) => {
    const settings = store.updateSettings(patch || {});
    if ('autoStart' in (patch || {})) app.setLoginItemSettings({ openAtLogin: settings.autoStart });
    if ('bridgeEnabled' in (patch || {}) || 'bridgePort' in (patch || {})) {
      bridge.start().catch((error) => send('bridge:error', error.message));
      refreshNativeConfig(app, store);
    }
    if ('proxyMode' in (patch || {}) || 'selectedProxy' in (patch || {}) || 'proxies' in (patch || {})) {
      await syncProxy(patch || {});
    }
    send('settings', settings);
    return settings;
  });
  ipcMain.handle('bridge:regenerate', () => {
    const settings = store.updateSettings({ bridgeToken: require('node:crypto').randomBytes(24).toString('hex') });
    refreshNativeConfig(app, store);
    send('settings', settings);
    return settings.bridgeToken;
  });
  ipcMain.handle('mirrors:test', (_event, url) => mirrors.testAll(url || store.getSettings().defaultTestUrl, { wait: false }));
  ipcMain.handle('extension:open', async () => {
    const target = extensionPath();
    if (!fs.existsSync(target)) throw new Error('浏览器扩展目录不存在');
    return shell.openPath(target);
  });
  ipcMain.handle('external:open', (_event, url) => {
    if (!isHttpUrl(url)) throw new Error('无效链接');
    return shell.openExternal(url);
  });
  ipcMain.handle('window:control', (_event, action) => {
    if (!mainWindow) return;
    if (action === 'minimize') mainWindow.minimize();
    if (action === 'maximize') mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize();
    if (action === 'close') mainWindow.close();
  });
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'assets', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    frame: false,
    backgroundColor: '#080b12',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: true,
      spellcheck: false,
      enableWebSQL: false,
      devTools: !app.isPackaged,
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  // If the renderer never reports ready-to-show (GPU reset, slow first paint on
  // a cold boot), still put the window on screen instead of leaving the user
  // staring at nothing for minutes.
  const showFallback = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show();
  }, 1500);
  mainWindow.webContents.once('did-finish-load', () => {
    clearTimeout(showFallback);
    markStartup('did-finish-load');
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show();
  });
  mainWindow.once('closed', () => clearTimeout(showFallback));
  mainWindow.webContents.on('render-process-gone', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.reload();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isHttpUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow.webContents.getURL()) event.preventDefault();
  });
  if (process.env.ELECTRON_START_URL) mainWindow.loadURL(process.env.ELECTRON_START_URL);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

if (gotLock) {
  app.whenReady().then(async () => {
    store = new Store(path.join(app.getPath('userData'), 'fastdownload.json'), {
      downloadPath: path.join(app.getPath('downloads'), 'FastDownload'),
    });
    mirrors = new MirrorManager(store, { fetchImpl: appFetch });
    downloads = new DownloadManager(store, mirrors, { fetchImpl: appFetch });
    bridge = new LocalBridge(store, downloads);
    downloads.on('change', (event) => {
      send('download:event', event);
      if (event.type === 'task' && event.payload?.source === 'browser' && event.payload?.status === 'queued') focusWindow();
    });
    downloads.on('completed', (task) => notify('下载完成', `${task.filename} 已保存`));
    downloads.on('task-error', ({ task }) => notify('下载需要处理', `${task.filename}：${task.error}`));
    mirrors.on('testing', (event) => send('mirror:testing', event));
    bridge.on('error', (error) => send('bridge:error', error.message));
    registerIpc();
    markStartup('store ready');
    // Window first so the app paints immediately; the proxy is applied in the
    // background because a stale PAC/WPAD entry can make setProxy take tens of
    // seconds, and startup used to wait for it before showing anything.
    createWindow();
    markStartup('window created');
    syncProxy().catch(() => {}).finally(() => { bridge.start().catch(() => {}); });
    setImmediate(() => {
      try { registerIntegration(app, store); } catch (error) { console.error('Native integration setup failed:', error); }
    });
    app.setLoginItemSettings({ openAtLogin: store.getSettings().autoStart });
    if (initialDownload) addBrowserDownload(initialDownload).catch(() => {});
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on('second-instance', (_event, argv) => {
    focusWindow();
    const url = downloadFromArgv(argv);
    if (url) addBrowserDownload(url).catch(() => {});
  });
  app.on('window-all-closed', () => { bridge?.stop(); app.quit(); });
  app.on('before-quit', () => { bridge?.stop(); downloads?.pauseAll(); });
}

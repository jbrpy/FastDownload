const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('fastdownload', {
  getState: () => invoke('state:get'),
  addTask: (url, options) => invoke('tasks:add', { url, options }),
  pauseTask: (id) => invoke('task:pause', id),
  resumeTask: (id) => invoke('task:resume', id),
  cancelTask: (id, deletePartial = false) => invoke('task:cancel', id, deletePartial),
  removeTask: (id, deleteFile = false) => invoke('task:remove', id, deleteFile),
  openTask: (id) => invoke('task:open', id),
  showTask: (id) => invoke('task:show', id),
  pauseAll: () => invoke('tasks:pause-all'),
  resumeAll: () => invoke('tasks:resume-all'),
  clearFinished: () => invoke('tasks:clear-finished'),
  selectDirectory: () => invoke('dialog:directory'),
  updateSettings: (patch) => invoke('settings:update', patch),
  regenerateToken: () => invoke('bridge:regenerate'),
  testMirrors: (url) => invoke('mirrors:test', url),
  openExtension: () => invoke('extension:open'),
  openExternal: (url) => invoke('external:open', url),
  windowControl: (action) => invoke('window:control', action),
  onDownloadEvent: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('download:event', listener);
    return () => ipcRenderer.removeListener('download:event', listener);
  },
  onMirrorTesting: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('mirror:testing', listener);
    return () => ipcRenderer.removeListener('mirror:testing', listener);
  },
  onSettings: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('settings', listener);
    return () => ipcRenderer.removeListener('settings', listener);
  },
  onBridgeError: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('bridge:error', listener);
    return () => ipcRenderer.removeListener('bridge:error', listener);
  },
});

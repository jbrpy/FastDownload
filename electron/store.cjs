const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DEFAULT_SETTINGS } = require('./constants.cjs');
const { clamp } = require('./utils.cjs');

class Store {
  constructor(filePath, defaults = {}) {
    this.filePath = filePath;
    this.defaults = { ...DEFAULT_SETTINGS, ...defaults };
    this.writeQueue = Promise.resolve();
    this.data = this.load();
  }

  load() {
    let saved = {};
    try {
      saved = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        try { fs.renameSync(this.filePath, `${this.filePath}.broken-${Date.now()}`); } catch { /* ignore */ }
      }
    }
    const settings = this.normalizeSettings({ ...this.defaults, ...(saved.settings || {}) });
    const tasks = Array.isArray(saved.tasks) ? saved.tasks.map((task) => ({
      ...task,
      // Old saves labelled every builtin route "GitHub 直连", including plain
      // websites; rename them so history stops claiming a GitHub mirror.
      mirrorName: task.mirrorName === 'GitHub 直连' ? '直连' : task.mirrorName,
      speed: 0,
      connections: 0,
      status: ['downloading', 'queued', 'probing'].includes(task.status) ? 'paused' : task.status,
      history: [],
    })) : [];
    return { version: 1, settings, tasks };
  }

  normalizeSettings(settings) {
    settings.maxThreads = clamp(settings.maxThreads, 1, 256);
    settings.maxConnections = clamp(Number(settings.maxConnections) || 32, 4, 64);
    settings.concurrentTasks = clamp(settings.concurrentTasks, 1, 5);
    settings.minChunkSize = clamp(settings.minChunkSize, 65536, 67108864);
    settings.speedTestBytes = clamp(settings.speedTestBytes, 32768, 1048576);
    settings.speedTestTimeout = clamp(settings.speedTestTimeout, 1500, 20000);
    settings.bridgePort = clamp(settings.bridgePort, 1024, 65535);
    settings.mirrorMode = settings.mirrorMode === 'fixed' ? 'fixed' : 'auto';
    settings.proxyMode = settings.proxyMode === 'fixed' ? 'fixed' : 'auto';
    settings.theme = settings.theme === 'light' ? 'light' : 'dark';
    if (!Array.isArray(settings.mirrors) || !settings.mirrors.length) settings.mirrors = structuredClone(this.defaults.mirrors);
    settings.mirrors = this.normalizeMirrors(settings.mirrors);
    settings.proxies = this.normalizeProxies(settings.proxies);
    if (!settings.proxies.some((proxy) => proxy.id === settings.selectedProxy)) settings.selectedProxy = 'system';
    if (!settings.bridgeToken) settings.bridgeToken = crypto.randomBytes(24).toString('hex');
    return settings;
  }

  // Builtin mirrors keep their display name, prefix and order in sync with the
// shipped defaults, so renames (like "GitHub 直连" -> "直连") reach existing
// installs while the user's enable/disable choice survives.
  normalizeMirrors(list) {
    const builtins = structuredClone(this.defaults.mirrors || []);
    const saved = Array.isArray(list) ? list : [];
    const merged = builtins.map((builtin) => {
      const match = saved.find((mirror) => mirror && mirror.id === builtin.id);
      return match ? { ...builtin, enabled: match.enabled !== false } : builtin;
    });
    for (const mirror of saved) {
      if (!mirror || typeof mirror.id !== 'string') continue;
      if (merged.some((item) => item.id === mirror.id)) continue;
      if (!mirror.prefix && mirror.id !== 'direct') continue;
      merged.push({
        id: mirror.id,
        name: String(mirror.name || mirror.id).slice(0, 40),
        prefix: String(mirror.prefix || ''),
        enabled: mirror.enabled !== false,
      });
    }
    return merged;
  }

  normalizeProxies(list) {
    const builtins = structuredClone(this.defaults.proxies || []);
    const saved = Array.isArray(list) ? list : [];
    const merged = builtins.map((builtin) => {
      const match = saved.find((proxy) => proxy && proxy.id === builtin.id);
      return match ? { ...builtin, enabled: match.enabled !== false } : builtin;
    });
    for (const proxy of saved) {
      if (!proxy || typeof proxy.id !== 'string') continue;
      if (merged.some((item) => item.id === proxy.id)) continue;
      const type = ['http', 'socks'].includes(proxy.type) ? proxy.type : 'http';
      if (!proxy.server || typeof proxy.server !== 'string') continue;
      merged.push({
        id: proxy.id,
        name: String(proxy.name || proxy.id).slice(0, 40),
        type,
        server: proxy.server.trim(),
        enabled: proxy.enabled !== false,
      });
    }
    return merged;
  }

  getSettings() { return structuredClone(this.data.settings); }
  getTasks() { return structuredClone(this.data.tasks); }

  updateSettings(patch) {
    this.data.settings = this.normalizeSettings({ ...this.data.settings, ...patch });
    this.save();
    return this.getSettings();
  }

  replaceTasks(tasks) {
    this.data.tasks = tasks;
    this.save();
  }

  save() {
    const snapshot = JSON.stringify(this.data, null, 2);
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true });
      const temp = `${this.filePath}.${process.pid}.tmp`;
      await fs.promises.writeFile(temp, snapshot, 'utf8');
      await fs.promises.rename(temp, this.filePath);
    }).catch((error) => console.error('Store write failed:', error));
    return this.writeQueue;
  }
}

module.exports = { Store };

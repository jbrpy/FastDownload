const { EventEmitter } = require('node:events');
const { isGitHubUrl } = require('./utils.cjs');

function mirrorTarget(mirror, originalUrl) {
  if (!mirror || mirror.id === 'direct' || !mirror.prefix) return originalUrl;
  if (mirror.prefix.includes('{url}')) return mirror.prefix.replaceAll('{url}', originalUrl);
  return `${mirror.prefix}${originalUrl}`;
}

class MirrorManager extends EventEmitter {
  constructor(store, options = {}) {
    super();
    this.store = store;
    this.fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
    this.testing = false;
  }

  candidates(originalUrl, settings = this.store.getSettings()) {
    const mirrors = settings.mirrors.filter((mirror) => mirror.enabled);
    if (!isGitHubUrl(originalUrl)) return mirrors.filter((mirror) => mirror.id === 'direct');
    return mirrors;
  }

  async probe(mirror, originalUrl, options = {}) {
    const startedAt = Date.now();
    const target = mirrorTarget(mirror, originalUrl);
    const controller = new AbortController();
    const bytes = options.bytes || 131072;
    const timeout = options.timeout || 6500;
    const timer = setTimeout(() => controller.abort(new Error('测速超时')), timeout);
    let latency = 0;
    let received = 0;
    try {
      const response = await this.fetchImpl(target, {
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          Range: `bytes=0-${bytes - 1}`,
          Accept: '*/*',
          'User-Agent': 'FastDownload/1.0 MirrorProbe',
          'Cache-Control': 'no-cache',
        },
      });
      latency = Date.now() - startedAt;
      if (!response.ok || ![200, 206].includes(response.status)) {
        throw new Error(`HTTP ${response.status}`);
      }
      const reader = response.body.getReader();
      while (received < bytes) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
      }
      try { await reader.cancel(); } catch { /* connection already closed */ }
      const elapsed = Math.max(1, Date.now() - startedAt) / 1000;
      const speed = Math.round(received / elapsed);
      const usable = received > 0;
      if (!usable) throw new Error('未返回测速数据');
      return {
        id: mirror.id,
        name: mirror.name,
        ok: true,
        latency,
        speed,
        bytes: received,
        score: Math.round(speed / (1 + latency / 1500)),
        supportsRange: response.status === 206,
        testedAt: Date.now(),
        target,
      };
    } catch (error) {
      return {
        id: mirror.id,
        name: mirror.name,
        ok: false,
        latency: latency || Date.now() - startedAt,
        speed: 0,
        score: 0,
        error: error.name === 'AbortError' ? '连接超时' : String(error.message || error).slice(0, 160),
        testedAt: Date.now(),
        target,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async testAll(originalUrl, options = {}) {
    if (this.testing && options.wait !== false) return this.currentTest;
    const settings = this.store.getSettings();
    const candidates = this.candidates(originalUrl, settings);
    this.testing = true;
    this.emit('testing', { testing: true, url: originalUrl });
    this.currentTest = Promise.all(candidates.map((mirror) => this.probe(mirror, originalUrl, {
      bytes: options.bytes || settings.speedTestBytes,
      timeout: options.timeout || settings.speedTestTimeout,
    }))).then((results) => {
      const mirrorResults = { ...settings.mirrorResults };
      results.forEach((result) => { mirrorResults[result.id] = result; });
      const available = results.filter((result) => result.ok).sort((a, b) => b.score - a.score);
      const patch = { mirrorResults, lastMirrorTestAt: Date.now() };
      if (settings.mirrorMode === 'auto' && available.length) patch.selectedMirror = available[0].id;
      this.store.updateSettings(patch);
      this.testing = false;
      this.emit('testing', { testing: false, results });
      this.emit('results', results);
      return results;
    }).catch((error) => {
      this.testing = false;
      this.emit('testing', { testing: false, error: error.message });
      throw error;
    });
    return this.currentTest;
  }

  async resolve(originalUrl, options = {}) {
    const settings = this.store.getSettings();
    const candidates = this.candidates(originalUrl, settings);
    const configured = candidates.find((mirror) => mirror.id === settings.selectedMirror);
    let selected = configured || candidates[0];
    if (settings.mirrorMode === 'auto' && isGitHubUrl(originalUrl)) {
      const results = await this.testAll(originalUrl, options);
      const best = results.filter((result) => result.ok).sort((a, b) => b.score - a.score)[0];
      // When every probe fails (slow network, mirror outage) keep the user's
      // configured mirror instead of silently dropping back to direct: that made
      // a GHFast selection show up as "direct" in the task card.
      if (best) selected = candidates.find((mirror) => mirror.id === best.id) || selected;
      else if (!configured) selected = candidates.find((mirror) => mirror.id === 'direct') || selected;
    }
    if (!selected) throw new Error('没有可用的下载镜像，请在设置中启用直连');
    return { mirror: selected, url: mirrorTarget(selected, originalUrl) };
  }
}

module.exports = { MirrorManager, mirrorTarget };

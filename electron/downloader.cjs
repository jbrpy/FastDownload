const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { mirrorTarget } = require('./mirrors.cjs');
const {
  id,
  clamp,
  filenameFromDisposition,
  filenameFromUrl,
  parseContentRange,
  createSegments,
  uniqueFilename,
  isHttpUrl,
  normalizeDownloadUrl,
} = require('./utils.cjs');

const ACTIVE_STATES = new Set(['downloading', 'queued', 'probing']);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 256 segments used to open 256 sockets at once; mirrors answer that with 429.
const INITIAL_CONNECTIONS = 32;
const MIN_CONNECTIONS = 8;
const MAX_CONNECTIONS = 64;
const MAX_RATE_LIMIT_RETRIES = 8;
// Mirrors mostly rate limit without a Retry-After header, so waits must stay
// short enough that a download keeps moving instead of parking for a minute.
const MAX_RATE_LIMIT_WAIT = 5000;

function parseRetryAfter(headers) {
  const raw = headers.get('retry-after');
  if (raw) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
    const date = Date.parse(raw);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  }
  const reset = Number(headers.get('x-ratelimit-reset'));
  if (Number.isFinite(reset) && reset > 0) {
    const remaining = reset * 1000 - Date.now();
    if (remaining > 0) return Math.min(remaining, 60000);
  }
  return 0;
}

function isRateLimited(status) {
  return status === 429 || status === 503;
}

// Counting semaphore with a shrinkable ceiling so a task can back off after 429.
class ConnectionGate {
  constructor(limit) {
    this.ceiling = Math.max(1, Math.min(limit, MAX_CONNECTIONS));
    this.limit = this.ceiling;
    this.active = 0;
    this.queue = [];
  }

  acquire() {
    if (this.active < this.limit) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.queue.push(resolve));
  }

  release() {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) {
      this.active += 1;
      next();
    }
  }

  shrink() {
    this.limit = Math.max(MIN_CONNECTIONS, Math.floor(this.limit / 2));
  }

  grow() {
    if (this.limit < this.ceiling) this.limit += 1;
  }
}

function segmentLimit(segmentCount, requestedConnections) {
  const wanted = Math.min(segmentCount, Number(requestedConnections) || INITIAL_CONNECTIONS);
  return Math.max(1, Math.min(wanted, MAX_CONNECTIONS));
}

class DownloadManager extends EventEmitter {
  constructor(store, mirrors, options = {}) {
    super();
    this.store = store;
    this.mirrors = mirrors;
    this.fetchImpl = options.fetchImpl || ((...args) => fetch(...args));
    this.tasks = store.data.tasks;
    this.active = new Map();
    this.maxConcurrent = store.getSettings().concurrentTasks;
  }

  list() { return this.store.getTasks(); }
  get(taskId) { return this.tasks.find((task) => task.id === taskId); }

  async add(input, options = {}) {
    const inputUrl = String(input || '').trim();
    const url = normalizeDownloadUrl(inputUrl, options.referrer || '');
    if (!isHttpUrl(url)) throw new Error('请输入有效的 HTTP 或 HTTPS 下载地址');
    const settings = this.store.getSettings();
    const now = Date.now();
    const task = {
      id: id(),
      url,
      requestUrl: '',
      finalUrl: '',
      filename: options.filename ? require('./utils.cjs').sanitizeFilename(options.filename) : filenameFromUrl(url),
      filenameLocked: Boolean(options.filename),
      path: '',
      tempPath: '',
      status: 'queued',
      total: 0,
      downloaded: 0,
      speed: 0,
      averageSpeed: 0,
      threads: 0,
      supportsRange: false,
      segments: [],
      mirrorId: '',
      mirrorName: '',
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      error: '',
      history: [],
      source: options.source || 'manual',
      referrer: options.referrer || '',
      hash: '',
    };
    this.tasks.unshift(task);
    this.store.save();
    this.emitChange('tasks', this.list());
    this.schedule();
    return structuredClone(task);
  }

  schedule() {
    this.maxConcurrent = this.store.getSettings().concurrentTasks;
    const running = [...this.active.values()].filter((entry) => !entry.done).length;
    let slots = Math.max(0, this.maxConcurrent - running);
    if (!slots) return;
    for (const task of this.tasks) {
      if (slots <= 0) break;
      if (task.status !== 'queued' || this.active.has(task.id)) continue;
      slots -= 1;
      const entry = {
        task,
        controllers: new Set(),
        paused: false,
        cancelled: false,
        done: false,
        gate: null,
        rateLimitUntil: 0,
        rateLimitHits: 0,
        generation: 0,
        mirrorTried: null,
      };
      this.active.set(task.id, entry);
      this.run(task, entry).finally(() => {
        entry.done = true;
        this.active.delete(task.id);
        this.store.save();
        this.emitChange('task', structuredClone(task));
        this.schedule();
      });
    }
  }

  async run(task, entry) {
    let sampleTimer;
    let lastBytes = task.downloaded || 0;
    let lastTime = Date.now();
    try {
      const settings = this.store.getSettings();
      if (!settings.downloadPath) throw new Error('请先在设置中选择下载目录');
      await fs.promises.mkdir(settings.downloadPath, { recursive: true });
      const partsDir = path.join(settings.downloadPath, '.fastdownload');
      await fs.promises.mkdir(partsDir, { recursive: true });
      task.tempPath = task.tempPath || path.join(partsDir, `${task.id}.part`);

      if (!task.requestUrl) {
        task.status = 'probing';
        task.error = '';
        this.emitChange('task', structuredClone(task));
        const resolved = await this.mirrors.resolve(task.url);
        task.requestUrl = resolved.url;
        task.mirrorId = resolved.mirror.id;
        task.mirrorName = resolved.mirror.name;
      }
      if (this.stopped(entry, task)) return;
      task.status = 'downloading';
      task.error = '';
      this.emitChange('task', structuredClone(task));

      let persistTick = 0;
      sampleTimer = setInterval(() => {
        const now = Date.now();
        const seconds = Math.max(0.1, (now - lastTime) / 1000);
        task.speed = Math.max(0, Math.round((task.downloaded - lastBytes) / seconds));
        const totalSeconds = Math.max(1, (now - task.createdAt) / 1000);
        task.averageSpeed = Math.round(task.downloaded / totalSeconds);
        task.history = [...(task.history || []), task.speed].slice(-48);
        // Show the sockets that are actually open instead of the segment count:
        // "256 分片" alone made a 32-connection download look idle.
        task.connections = entry.gate ? entry.gate.active : 0;
        lastBytes = task.downloaded;
        lastTime = now;
        // Serializing every task + 256 segment objects to disk every second was
        // the largest steady CPU/IO cost. Persist a checkpoint every 6 seconds;
        // pause/complete/error paths still save immediately.
        persistTick += 1;
        if (persistTick % 4 === 0) this.store.save();
        this.emitChange('task', structuredClone(task));
      }, 1500);

      const metadata = await this.inspect(task, entry);
      if (this.stopped(entry, task)) return;
      this.applyMetadata(task, metadata);
      if (metadata.supportsRange && metadata.total > 0) {
        await this.downloadSegmented(task, entry, settings);
      } else {
        await this.downloadSingle(task, entry, metadata);
      }
      if (this.stopped(entry, task)) return;
      if (settings.verifyChecksum) task.hash = await this.sha256(task.tempPath);
      await this.finalize(task, settings.downloadPath);
      task.status = 'completed';
      task.speed = 0;
      task.completedAt = Date.now();
      task.updatedAt = Date.now();
      task.error = '';
      this.store.save();
      this.emitChange('task', structuredClone(task));
      this.emit('completed', structuredClone(task));
    } catch (error) {
      entry.controllers.forEach((controller) => controller.abort());
      task.speed = 0;
      task.updatedAt = Date.now();
      if (!this.stopped(entry, task)) {
        task.status = 'error';
        task.error = this.friendlyError(error);
        this.emit('task-error', { task: structuredClone(task), error: task.error });
      }
      this.store.save();
      this.emitChange('task', structuredClone(task));
    } finally {
      if (sampleTimer) clearInterval(sampleTimer);
      entry.controllers.forEach((controller) => controller.abort());
      task.speed = 0;
      if (entry.cancelled && entry.deletePartial) {
        try { await fs.promises.rm(task.tempPath, { force: true }); } catch { /* ignore */ }
      }
      this.store.save();
    }
  }

  stopped(entry, task) {
    return entry.paused || entry.cancelled || task.status === 'paused' || task.status === 'cancelled';
  }

  friendlyError(error) {
    if (!error) return '未知下载错误';
    if (error.name === 'AbortError') return '连接已中止或超时';
    const message = String(error.message || error);
    if (message.includes('ENOTFOUND')) return '域名解析失败，请检查网络或更换镜像';
    if (message.includes('ECONNRESET')) return '连接被服务器重置，可点击继续重试';
    if (message.includes('CERT')) return '镜像证书校验失败，建议更换镜像';
    return message.slice(0, 300);
  }

  async fetch(task, entry, headers = {}, headerTimeout = 30000) {
    if (this.stopped(entry, task)) throw new DOMException('Download stopped', 'AbortError');
    const controller = new AbortController();
    entry.controllers.add(controller);
    const timer = setTimeout(() => controller.abort(new Error('服务器响应超时')), headerTimeout);
    try {
      const response = await this.fetchImpl(task.requestUrl, {
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          Accept: '*/*',
          'User-Agent': 'Mozilla/5.0 FastDownload/1.0',
          ...(task.referrer ? { Referer: task.referrer } : {}),
          ...headers,
        },
      });
      clearTimeout(timer);
      return { response, controller };
    } catch (error) {
      clearTimeout(timer);
      entry.controllers.delete(controller);
      throw error;
    }
  }

  // Wait out a 429 window before opening the next socket, so retries do not
  // keep hammering a mirror that already told us to slow down.
  async cooldown(entry) {
    const delay = (entry.rateLimitUntil || 0) - Date.now();
    if (delay > 0) await wait(delay);
  }

  applyRateLimit(entry, hintMs = 0) {
    entry.rateLimitHits = (entry.rateLimitHits || 0) + 1;
    entry.gate?.shrink();
    const step = Math.min(4, Math.max(0, entry.rateLimitHits - 1));
    const backoff = hintMs > 0
      ? Math.min(MAX_RATE_LIMIT_WAIT, hintMs)
      : Math.min(MAX_RATE_LIMIT_WAIT, 400 * 2 ** step);
    entry.rateLimitUntil = Math.max(entry.rateLimitUntil || 0, Date.now() + backoff + Math.random() * 250);
    return backoff;
  }

  triedMirrors(task, entry) {
    if (!entry.mirrorTried) entry.mirrorTried = new Set(task.mirrorId ? [task.mirrorId] : []);
    else if (task.mirrorId) entry.mirrorTried.add(task.mirrorId);
    return entry.mirrorTried;
  }

  // A mirror can stay rate limited for minutes (per-IP quota). When the current
  // one keeps refusing, move the task to the next enabled mirror and keep the
  // bytes already written: Range requests are stateless, only offsets matter.
  rotateMirror(task, entry, tried) {
    if (!this.mirrors || typeof this.mirrors.candidates !== 'function') return false;
    let candidates = [];
    try { candidates = this.mirrors.candidates(task.url) || []; } catch { return false; }
    const next = candidates.find((mirror) => !tried.has(mirror.id));
    if (!next) return false;
    tried.add(next.id);
    task.mirrorId = next.id;
    task.mirrorName = next.name;
    task.requestUrl = mirrorTarget(next, task.url);
    task.updatedAt = Date.now();
    entry.rateLimitHits = 0;
    entry.rateLimitUntil = 0;
    entry.generation = (entry.generation || 0) + 1;
    entry.controllers.forEach((controller) => controller.abort(new Error('切换镜像')));
    this.emitChange('task', structuredClone(task));
    return true;
  }

  async inspect(task, entry) {
    // The probe itself can be the first request a mirror rate limits, so it gets
    // its own budget and is allowed to move to another mirror instead of failing.
    const tried = this.triedMirrors(task, entry);
    const maxAttempts = 6;
    let attempt = 0;
    while (attempt < maxAttempts) {
      attempt += 1;
      await this.cooldown(entry);
      let response;
      let controller;
      try {
        ({ response, controller } = await this.fetch(task, entry, { Range: 'bytes=0-0', 'Cache-Control': 'no-cache' }, 20000));
      } catch (error) {
        // A mirror that cannot even answer the probe is worth skipping: the next
        // candidate may be perfectly healthy.
        if (this.rotateMirror(task, entry, tried)) {
          attempt = 0;
          continue;
        }
        throw error;
      }
      try {
        if (isRateLimited(response.status)) {
          this.applyRateLimit(entry, parseRetryAfter(response.headers));
          try { await response.body?.cancel(); } catch { /* ignore */ }
          if (entry.rateLimitHits >= 3 && this.rotateMirror(task, entry, tried)) {
            attempt = 0;
            continue;
          }
          if (attempt >= maxAttempts) throw new Error(`服务器持续限流（HTTP ${response.status}），已自动更换镜像并退避重试，请稍后再试`);
          continue;
        }
        if (!response.ok || ![200, 206].includes(response.status)) {
          try { await response.body?.cancel(); } catch { /* ignore */ }
          if (response.status >= 500 && this.rotateMirror(task, entry, tried)) {
            attempt = 0;
            continue;
          }
          throw new Error(`服务器返回 HTTP ${response.status}`);
        }
        const range = parseContentRange(response.headers.get('content-range'));
        const length = Number(response.headers.get('content-length') || 0);
        const metadata = {
          supportsRange: response.status === 206 && Boolean(range),
          total: range ? (range.total ?? 0) : length,
          etag: response.headers.get('etag') || '',
          lastModified: response.headers.get('last-modified') || '',
          disposition: response.headers.get('content-disposition') || '',
          finalUrl: response.url || task.requestUrl,
        };
        try { await response.body?.cancel(); } catch { /* ignore */ }
        entry.rateLimitHits = 0;
        return metadata;
      } finally {
        entry.controllers.delete(controller);
      }
    }
    throw new Error('服务器持续限流，请稍后重试或更换镜像');
  }

  applyMetadata(task, metadata) {
    if (!task.filenameLocked && metadata.disposition) {
      task.filename = filenameFromDisposition(metadata.disposition) || task.filename;
    }
    task.finalUrl = metadata.finalUrl;
    task.supportsRange = metadata.supportsRange;
    const changed = task.total && metadata.total && task.total !== metadata.total;
    const validatorChanged = task.etag && metadata.etag && task.etag !== metadata.etag;
    if (changed || validatorChanged) {
      task.downloaded = 0;
      task.segments = [];
    }
    task.total = metadata.total;
    task.etag = metadata.etag;
    task.lastModified = metadata.lastModified;
    task.updatedAt = Date.now();
    this.store.save();
    this.emitChange('task', structuredClone(task));
  }

  async downloadSegmented(task, entry, settings) {
    let fileExists = true;
    try { await fs.promises.access(task.tempPath); } catch { fileExists = false; }
    if (!fileExists || !Array.isArray(task.segments) || !task.segments.length) {
      task.segments = createSegments(task.total, settings.maxThreads, settings.minChunkSize);
      task.downloaded = 0;
    }
    if (!task.segments.length) throw new Error('无法创建下载分片');
    task.threads = task.segments.length;
    task.downloaded = task.segments.reduce((sum, segment) => sum + (segment.downloaded || 0), 0);
    // Segments stay as fine-grained ranges, but only a limited number of sockets
    // run at once; 256 parallel Range requests is what triggers HTTP 429.
    entry.gate = new ConnectionGate(segmentLimit(task.segments.length, settings.maxConnections));
    task.connections = 0;
    const handle = await fs.promises.open(task.tempPath, 'r+').catch(async () => fs.promises.open(task.tempPath, 'w+'));
    let rangeUnsupported = false;
    const tried = this.triedMirrors(task, entry);
    try {
      await handle.truncate(task.total);
      // One round runs at most one generation of segments; if the mirror stays
      // rate limited the round is thrown away and replayed against another mirror.
      while (true) {
        try {
          await Promise.all(task.segments.map((segment) => this.downloadSegment(task, entry, segment, handle)));
          break;
        } catch (error) {
          const retryable = error && (error.code === 'RATE_LIMIT' || error.code === 'MIRROR_FAIL');
          if (!retryable) throw error;
          if (!this.rotateMirror(task, entry, tried)) {
            throw new Error(error.code === 'RATE_LIMIT' ? '所有镜像都在限流，请稍后点击继续重试' : `所有镜像都无法完成下载：${this.friendlyError(error)}`);
          }
          entry.gate = new ConnectionGate(segmentLimit(task.segments.length, settings.maxConnections));
          await wait(120);
          if (this.stopped(entry, task)) return;
        }
      }
    } catch (error) {
      if (error && error.code === 'RANGE_UNSUPPORTED') {
        entry.generation = (entry.generation || 0) + 1;
        entry.controllers.forEach((controller) => controller.abort());
        rangeUnsupported = true;
      } else {
        throw error;
      }
    } finally {
      await handle.close();
    }
    if (this.stopped(entry, task)) return;
    if (rangeUnsupported) {
      task.supportsRange = false;
      task.segments = [];
      task.downloaded = 0;
      entry.rateLimitHits = 0;
      this.emitChange('task', structuredClone(task));
      await this.downloadSingle(task, entry);
      return;
    }
    if (task.downloaded !== task.total) throw new Error(`分片大小校验失败：${task.downloaded}/${task.total}`);
    this.store.save();
  }

  async downloadSegment(task, entry, segment, handle) {
    const maxAttempts = 4;
    let attempt = 0;
    let rateLimitHits = 0;
    const generation = entry.generation || 0;
    const stale = () => (entry.generation || 0) !== generation;
    while (attempt < maxAttempts) {
      if (stale() || this.stopped(entry, task)) return;
      const from = segment.start + (segment.downloaded || 0);
      if (from > segment.end) return;
      await this.cooldown(entry);
      if (stale() || this.stopped(entry, task)) return;
      // Pin the gate: a mirror switch replaces entry.gate mid-flight, and this
      // socket must release the gate it actually acquired.
      const gate = entry.gate;
      await gate.acquire();
      if (stale() || this.stopped(entry, task)) {
        gate.release();
        return;
      }
      let controller;
      let stallTimer;
      try {
        const result = await this.fetch(task, entry, { Range: `bytes=${from}-${segment.end}` });
        controller = result.controller;
        const response = result.response;
        if (isRateLimited(response.status)) {
          rateLimitHits += 1;
          this.applyRateLimit(entry, parseRetryAfter(response.headers));
          try { await response.body?.cancel(); } catch { /* ignore */ }
          if (rateLimitHits > MAX_RATE_LIMIT_RETRIES) {
            const limited = new Error(`镜像限流（HTTP ${response.status}）`);
            limited.code = 'RATE_LIMIT';
            throw limited;
          }
          continue;
        }
        if (response.status === 200) {
          const error = new Error('镜像未按 Range 返回分片（HTTP 200）');
          error.code = 'RANGE_UNSUPPORTED';
          throw error;
        }
        if (response.status !== 206) throw new Error(`分片服务器未返回 206（实际 ${response.status}）`);
        const contentRange = parseContentRange(response.headers.get('content-range'));
        if (!contentRange || contentRange.start !== from) throw new Error('分片响应起点不匹配，已停止以避免文件损坏');
        entry.rateLimitHits = 0;
        const reader = response.body.getReader();
        let position = from;
        const resetStallTimer = () => {
          clearTimeout(stallTimer);
          stallTimer = setTimeout(() => controller.abort(new Error('分片传输停滞')), 45000);
        };
        resetStallTimer();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (stale() || this.stopped(entry, task)) {
            await reader.cancel();
            return;
          }
          resetStallTimer();
          const data = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
          if (position + data.length > segment.end + 1) throw new Error('服务器返回的数据超出分片范围');
          let offset = 0;
          while (offset < data.length) {
            const { bytesWritten } = await handle.write(data, offset, data.length - offset, position + offset);
            offset += bytesWritten;
          }
          position += data.length;
          segment.downloaded = (segment.downloaded || 0) + data.length;
          task.downloaded += data.length;
          task.updatedAt = Date.now();
          if (Date.now() - (entry.lastSave || 0) > 1000) {
            entry.lastSave = Date.now();
            this.store.save();
          }
        }
        clearTimeout(stallTimer);
        if (position !== segment.end + 1) throw new Error(`分片响应不完整：${position - from}/${segment.end - from + 1}`);
        entry.gate.grow();
        return;
      } catch (error) {
        clearTimeout(stallTimer);
        if (stale() || this.stopped(entry, task)) return;
        if (error && (error.code === 'RANGE_UNSUPPORTED' || error.code === 'RATE_LIMIT')) throw error;
        attempt += 1;
        if (attempt >= maxAttempts) {
          const failed = new Error(`分片 ${segment.index + 1} 下载失败：${this.friendlyError(error)}`);
          const transient = error && (error.name === 'AbortError'
            || /超时|重置|中止|中断|ENOTFOUND|ECONNRESET|fetch failed|other side closed/i.test(String(error.message || '')));
          failed.code = transient ? 'MIRROR_FAIL' : 'SEGMENT_FAIL';
          throw failed;
        }
        await wait(500 * attempt + Math.random() * 300);
      } finally {
        if (controller) entry.controllers.delete(controller);
        gate.release();
      }
    }
  }

  async downloadSingle(task, entry) {
    task.threads = 1;
    task.segments = [];
    task.downloaded = 0;
    let response;
    let controller;
    const tried = this.triedMirrors(task, entry);
    const maxAttempts = 4;
    let attempt = 0;
    while (attempt < maxAttempts) {
      attempt += 1;
      await this.cooldown(entry);
      const result = await this.fetch(task, entry, {});
      response = result.response;
      controller = result.controller;
      if (!isRateLimited(response.status)) break;
      try { await response.body?.cancel(); } catch { /* ignore */ }
      entry.controllers.delete(controller);
      controller = null;
      this.applyRateLimit(entry, parseRetryAfter(response.headers));
      if (entry.rateLimitHits >= 2 && this.rotateMirror(task, entry, tried)) {
        task.downloaded = 0;
        attempt = 0;
        continue;
      }
      if (attempt >= maxAttempts) throw new Error('所有镜像都在限流，请稍后点击继续重试');
    }
    try {
      if (!response.ok) throw new Error(`服务器返回 HTTP ${response.status}`);
      if (!task.total) task.total = Number(response.headers.get('content-length') || 0);
      await fs.promises.mkdir(path.dirname(task.tempPath), { recursive: true });
      const output = fs.createWriteStream(task.tempPath, { flags: 'w' });
      const input = Readable.fromWeb(response.body);
      input.on('data', (chunk) => {
        task.downloaded += chunk.length;
        task.updatedAt = Date.now();
        if (Date.now() - (entry.lastSave || 0) > 1000) {
          entry.lastSave = Date.now();
          this.store.save();
          this.emitChange('task', structuredClone(task));
        }
      });
      await pipeline(input, output);
    } finally {
      entry.controllers.delete(controller);
    }
  }

  async finalize(task, downloadPath) {
    if (task.total && task.downloaded !== task.total) throw new Error('文件大小校验失败');
    const preferred = path.join(downloadPath, task.filename);
    const candidate = uniqueFilename(preferred);
    let index = 0;
    while (fs.existsSync(candidate(index))) index += 1;
    const destination = candidate(index);
    await fs.promises.rename(task.tempPath, destination);
    task.path = destination;
    task.filename = path.basename(destination);
  }

  async sha256(filePath) {
    const hash = crypto.createHash('sha256');
    await pipeline(fs.createReadStream(filePath), hash);
    return hash.digest('hex');
  }

  pause(taskId) {
    const task = this.get(taskId);
    if (!task || !ACTIVE_STATES.has(task.status)) return false;
    task.status = 'paused';
    task.speed = 0;
    const entry = this.active.get(taskId);
    if (entry) {
      entry.paused = true;
      entry.controllers.forEach((controller) => controller.abort());
    }
    this.store.save();
    this.emitChange('task', structuredClone(task));
    return true;
  }

  resume(taskId) {
    const task = this.get(taskId);
    if (!task || !['paused', 'error', 'cancelled'].includes(task.status)) return false;
    task.status = 'queued';
    task.error = '';
    task.speed = 0;
    this.store.save();
    this.emitChange('task', structuredClone(task));
    this.schedule();
    return true;
  }

  cancel(taskId, deletePartial = false) {
    const task = this.get(taskId);
    if (!task || task.status === 'completed') return false;
    task.status = 'cancelled';
    task.speed = 0;
    const entry = this.active.get(taskId);
    if (entry) {
      entry.cancelled = true;
      entry.deletePartial = deletePartial;
      entry.controllers.forEach((controller) => controller.abort());
    } else if (deletePartial && task.tempPath) {
      fs.promises.rm(task.tempPath, { force: true }).catch(() => {});
    }
    this.store.save();
    this.emitChange('task', structuredClone(task));
    return true;
  }

  async remove(taskId, deleteFile = false) {
    const task = this.get(taskId);
    if (!task) return false;
    if (this.active.has(taskId)) {
      this.cancel(taskId, false);
      const started = Date.now();
      while (this.active.has(taskId) && Date.now() - started < 5000) await wait(50);
    }
    if (deleteFile) {
      if (task.path) await fs.promises.rm(task.path, { force: true }).catch(() => {});
      if (task.tempPath) await fs.promises.rm(task.tempPath, { force: true }).catch(() => {});
    } else if (task.status !== 'completed' && task.tempPath) {
      await fs.promises.rm(task.tempPath, { force: true }).catch(() => {});
    }
    this.tasks = this.tasks.filter((item) => item.id !== taskId);
    this.store.replaceTasks(this.tasks);
    this.emitChange('tasks', this.list());
    return true;
  }

  pauseAll() { this.tasks.forEach((task) => { if (ACTIVE_STATES.has(task.status)) this.pause(task.id); }); }
  resumeAll() { this.tasks.forEach((task) => { if (['paused', 'error'].includes(task.status)) this.resume(task.id); }); }

  clearFinished() {
    this.tasks = this.tasks.filter((task) => !['completed', 'cancelled'].includes(task.status));
    this.store.replaceTasks(this.tasks);
    this.emitChange('tasks', this.list());
  }

  emitChange(type, payload) { this.emit('change', { type, payload }); }
}

module.exports = { DownloadManager };

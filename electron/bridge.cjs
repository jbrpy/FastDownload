const http = require('node:http');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { isHttpUrl } = require('./utils.cjs');

class LocalBridge extends EventEmitter {
  constructor(store, downloads) {
    super();
    this.store = store;
    this.downloads = downloads;
    this.server = null;
  }

  authorized(request) {
    const origin = String(request.headers.origin || '');
    if (/^chrome-extension:\/\/[a-p]{32}\/?$/i.test(origin)) return true;
    const expected = this.store.getSettings().bridgeToken;
    const provided = String(request.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!expected) return false;
    const expectedBuffer = Buffer.from(expected);
    const providedBuffer = Buffer.from(provided);
    if (providedBuffer.length !== expectedBuffer.length) return false;
    return crypto.timingSafeEqual(providedBuffer, expectedBuffer);
  }

  json(response, status, data) {
    const origin = String(response.req?.headers.origin || '');
    const allowedOrigin = /^chrome-extension:\/\/[a-p]{32}\/?$/i.test(origin) ? origin : 'null';
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Cache-Control': 'no-store',
    });
    response.end(JSON.stringify(data));
  }

  async body(request) {
    let text = '';
    for await (const chunk of request) {
      text += chunk;
      if (text.length > 65536) throw new Error('请求内容过大');
    }
    return text ? JSON.parse(text) : {};
  }

  async handle(request, response) {
    if (request.method === 'OPTIONS') return this.json(response, 204, {});
    if (!this.authorized(request)) return this.json(response, 401, { ok: false, error: '未授权的本机请求' });
    const url = new URL(request.url, 'http://127.0.0.1');
    if (request.method === 'GET' && url.pathname === '/health') {
      return this.json(response, 200, { ok: true, app: 'FastDownload', version: '1.1.0' });
    }
    if (request.method === 'GET' && url.pathname === '/tasks') {
      const tasks = this.downloads.list().slice(0, 30).map((task) => ({
        id: task.id,
        url: task.url,
        filename: task.filename,
        status: task.status,
        total: task.total,
        downloaded: task.downloaded,
        speed: task.speed,
        createdAt: task.createdAt,
      }));
      return this.json(response, 200, { ok: true, tasks });
    }
    if (request.method === 'POST' && url.pathname === '/tasks') {
      const body = await this.body(request);
      if (!isHttpUrl(body.url)) return this.json(response, 400, { ok: false, error: '无效下载地址' });
      const task = await this.downloads.add(body.url, {
        filename: body.filename || '',
        referrer: body.referrer || '',
        source: 'browser',
      });
      return this.json(response, 201, { ok: true, task: { id: task.id, filename: task.filename, status: task.status } });
    }
    return this.json(response, 404, { ok: false, error: '接口不存在' });
  }

  async start() {
    this.stop();
    const settings = this.store.getSettings();
    if (!settings.bridgeEnabled) return;
    this.server = http.createServer((request, response) => {
      this.handle(request, response).catch((error) => {
        if (!response.headersSent) this.json(response, 400, { ok: false, error: error.message });
        else response.end();
      });
    });
    this.server.on('error', (error) => {
      this.emit('error', error);
      console.error('Local bridge error:', error);
    });
    await new Promise((resolve) => this.server.listen(settings.bridgePort, '127.0.0.1', resolve));
    console.log(`FastDownload browser bridge listening on 127.0.0.1:${settings.bridgePort}`);
  }

  stop() {
    if (this.server) this.server.close();
    this.server = null;
  }
}

module.exports = { LocalBridge };

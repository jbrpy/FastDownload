const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { createSegments, parseContentRange, filenameFromDisposition, normalizeDownloadUrl } = require('../electron/utils.cjs');
const { mirrorTarget } = require('../electron/mirrors.cjs');
const { Store } = require('../electron/store.cjs');
const { DownloadManager } = require('../electron/downloader.cjs');

test('creates exactly 256 contiguous ranges without gaps', () => {
  const total = 256 * 65536;
  const segments = createSegments(total, 256, 65536);
  assert.equal(segments.length, 256);
  assert.equal(segments[0].start, 0);
  assert.equal(segments.at(-1).end, total - 1);
  segments.forEach((segment, index) => {
    if (index) assert.equal(segment.start, segments[index - 1].end + 1);
  });
});

test('parses HTTP metadata safely', () => {
  assert.deepEqual(parseContentRange('bytes 10-19/100'), { start: 10, end: 19, total: 100 });
  assert.equal(parseContentRange('invalid'), null);
  assert.equal(filenameFromDisposition("attachment; filename*=UTF-8''%E6%B5%8B%E8%AF%95.zip"), '测试.zip');
  assert.equal(mirrorTarget({ id: 'gh', prefix: 'https://ghfast.top/' }, 'https://github.com/a/b'), 'https://ghfast.top/https://github.com/a/b');
});

test('restores canonical GitHub release URLs from signed asset redirects', () => {
  const signed = 'https://release-assets.githubusercontent.com/github-production-release-asset/1476497562/asset-id?sp=r&sv=2018-11-09&sr=b&rscd=attachment%3B+filename%3DFastDownload-1.2.0-x64-Setup.exe&sig=x';
  const referrer = 'https://github.com/jbrpy/FastDownload/releases/tag/v1.2.0';
  assert.equal(
    normalizeDownloadUrl(signed, referrer),
    'https://github.com/jbrpy/FastDownload/releases/download/v1.2.0/FastDownload-1.2.0-x64-Setup.exe',
  );
  assert.equal(
    normalizeDownloadUrl(signed, 'https://github.com/jbrpy/FastDownload/releases/expanded_assets/v1.2.0'),
    'https://github.com/jbrpy/FastDownload/releases/download/v1.2.0/FastDownload-1.2.0-x64-Setup.exe',
  );
  assert.equal(normalizeDownloadUrl(signed, ''), signed);
  assert.equal(normalizeDownloadUrl('https://example.com/file.zip', referrer), 'https://example.com/file.zip');
});

test('downloads and verifies a file using 256 simultaneous range segments', { timeout: 60000 }, async (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'fastdownload-test-'));
  const data = crypto.randomBytes(256 * 65536);
  const server = http.createServer((request, response) => {
    const match = /bytes=(\d+)-(\d*)/.exec(request.headers.range || '');
    if (!match) {
      response.writeHead(200, { 'Content-Length': data.length, 'Accept-Ranges': 'bytes' });
      response.end(request.method === 'HEAD' ? undefined : data);
      return;
    }
    const start = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), data.length - 1) : data.length - 1;
    const body = data.subarray(start, end + 1);
    response.writeHead(206, {
      'Content-Length': body.length,
      'Content-Range': `bytes ${start}-${end}/${data.length}`,
      'Accept-Ranges': 'bytes',
      'ETag': '"fastdownload-test-v1"',
      'Content-Disposition': 'attachment; filename="range-test.bin"',
    });
    response.end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  const store = new Store(path.join(directory, 'store.json'), { downloadPath: directory });
  store.updateSettings({ maxThreads: 256, minChunkSize: 65536, verifyChecksum: true, mirrors: [{ id: 'direct', name: 'Direct', prefix: '', enabled: true }] });
  const mirrors = { resolve: async (url) => ({ url, mirror: { id: 'direct', name: 'Direct' } }) };
  const manager = new DownloadManager(store, mirrors);
  const completed = once(manager, 'completed');
  context.after(async () => {
    manager.pauseAll();
    while (manager.active.size) await new Promise((resolve) => setTimeout(resolve, 10));
    await store.save();
    server.close();
    await fs.promises.rm(directory, { recursive: true, force: true });
  });
  const added = await manager.add(`http://127.0.0.1:${port}/range-test.bin`);
  const [task] = await completed;
  assert.equal(task.id, added.id);
  assert.equal(task.status, 'completed');
  assert.equal(task.threads, 256);
  assert.equal(task.downloaded, data.length);
  assert.equal(task.total, data.length);
  assert.equal(fs.readFileSync(task.path).equals(data), true);
  assert.equal(task.hash, crypto.createHash('sha256').update(data).digest('hex'));
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { LocalBridge } = require('../electron/bridge.cjs');

test('extension origin works without token while websites remain unauthorized', async (context) => {
  const store = { getSettings: () => ({ bridgeEnabled: true, bridgePort: 0, bridgeToken: 'secret-token' }) };
  const downloads = {
    list: () => [],
    add: async (url) => ({ id: 'task-1', filename: 'file.zip', status: 'queued', url }),
  };
  const bridge = new LocalBridge(store, downloads);
  await bridge.start();
  context.after(() => bridge.stop());
  const port = bridge.server.address().port;
  const endpoint = `http://127.0.0.1:${port}`;
  const extensionHeaders = { Origin: 'chrome-extension://hbagnanoabclckjkodppchoganmalkgf', 'Content-Type': 'application/json' };
  const health = await fetch(`${endpoint}/health`, { headers: extensionHeaders });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('access-control-allow-origin'), extensionHeaders.Origin);
  const added = await fetch(`${endpoint}/tasks`, { method: 'POST', headers: extensionHeaders, body: JSON.stringify({ url: 'https://example.com/file.zip' }) });
  assert.equal(added.status, 201);
  assert.equal((await added.json()).task.id, 'task-1');
  const website = await fetch(`${endpoint}/health`, { headers: { Origin: 'https://example.com' } });
  assert.equal(website.status, 401);
  const native = await fetch(`${endpoint}/health`, { headers: { Authorization: 'Bearer secret-token' } });
  assert.equal(native.status, 200);
});

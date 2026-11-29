const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildProxyConfig, normalizeProxyServer, proxyRulesFor, describeProxy } = require('../electron/proxy.cjs');
const { Store } = require('../electron/store.cjs');

const settings = (patch) => ({
  proxyMode: 'fixed',
  selectedProxy: 'local',
  proxies: [{ id: 'local', name: 'Local', type: 'http', server: '127.0.0.1:7890', enabled: true }],
  ...patch,
});

test('parses proxy servers with optional scheme', () => {
  assert.deepEqual(normalizeProxyServer('127.0.0.1:7890'), { scheme: 'http', host: '127.0.0.1', port: 7890 });
  assert.deepEqual(normalizeProxyServer('http://127.0.0.1:7890/'), { scheme: 'http', host: '127.0.0.1', port: 7890 });
  assert.deepEqual(normalizeProxyServer('socks5://127.0.0.1:1080'), { scheme: 'socks5', host: '127.0.0.1', port: 1080 });
  assert.equal(normalizeProxyServer('127.0.0.1'), null);
  assert.equal(normalizeProxyServer('http://127.0.0.1:99999'), null);
  assert.equal(normalizeProxyServer('ftp://127.0.0.1:21'), null);
});

test('builds Electron proxy configuration for each strategy', () => {
  assert.deepEqual(buildProxyConfig(settings({ proxyMode: 'auto' })), { mode: 'system' });
  assert.deepEqual(buildProxyConfig(settings({ selectedProxy: 'direct', proxies: [{ id: 'direct', type: 'direct', enabled: true }] })), { mode: 'direct' });
  assert.deepEqual(buildProxyConfig(settings({ selectedProxy: 'system', proxies: [{ id: 'system', type: 'system', enabled: true }] })), { mode: 'system' });
  assert.deepEqual(buildProxyConfig(settings()), {
    mode: 'fixed_servers',
    proxyRules: 'http=127.0.0.1:7890;https=127.0.0.1:7890',
    proxyBypassRules: '<local>,127.0.0.1,localhost',
  });
  const socks = buildProxyConfig(settings({ proxies: [{ id: 'local', type: 'socks', server: 'socks5://127.0.0.1:1080', enabled: true }] }));
  assert.equal(socks.proxyRules, 'socks5=127.0.0.1:1080');
  assert.equal(proxyRulesFor('bad-server'), '');
  assert.equal(describeProxy(settings()), 'Local（127.0.0.1:7890）');
});

test('store migrates old settings and keeps proxy strategies valid', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'fastdownload-proxy-'));
  const file = path.join(directory, 'store.json');
  fs.writeFileSync(file, JSON.stringify({ version: 1, settings: { downloadPath: directory }, tasks: [] }), 'utf8');
  const store = new Store(file);
  const migrated = store.getSettings();
  assert.deepEqual(migrated.proxies.map((proxy) => proxy.id), ['system', 'direct']);
  assert.equal(migrated.selectedProxy, 'system');
  assert.equal(migrated.proxyMode, 'auto');

  const updated = store.updateSettings({
    proxyMode: 'fixed',
    selectedProxy: 'proxy-1',
    proxies: [...migrated.proxies, { id: 'proxy-1', name: '本地', type: 'socks', server: 'socks5://127.0.0.1:1080', enabled: true }],
  });
  assert.equal(updated.selectedProxy, 'proxy-1');
  assert.equal(updated.proxies.at(-1).type, 'socks');

  const removed = store.updateSettings({ selectedProxy: 'missing' });
  assert.equal(removed.selectedProxy, 'system');
  fs.rmSync(directory, { recursive: true, force: true });
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { downloadFromArgv } = require('../electron/native-integration.cjs');

function invokeNative(hostPath, message, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const child = spawn(hostPath, { windowsHide: true });
    const chunks = [];
    const errors = [];
    const timer = setTimeout(() => { child.kill(); reject(new Error('Native host timed out')); }, timeout);
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => errors.push(chunk));
    child.on('error', reject);
    child.on('close', () => {
      clearTimeout(timer);
      const output = Buffer.concat(chunks);
      if (output.length < 4) {
        reject(new Error(`No native response: ${Buffer.concat(errors).toString()}`));
        return;
      }
      const length = output.readUInt32LE(0);
      try { resolve(JSON.parse(output.subarray(4, 4 + length).toString('utf8'))); }
      catch (error) { reject(error); }
    });
    const body = Buffer.from(JSON.stringify(message));
    const length = Buffer.alloc(4);
    length.writeUInt32LE(body.length);
    child.stdin.write(Buffer.concat([length, body]));
    child.stdin.end();
  });
}

test('protocol arguments preserve the original download URL', () => {
  const url = 'https://github.com/user/repo/releases/download/v1/file name.zip';
  assert.equal(downloadFromArgv(['app', `fastdownload://add?url=${encodeURIComponent(url)}`]), url);
  assert.equal(downloadFromArgv(['app', `--add-download=${encodeURIComponent(url)}`]), '');
  assert.equal(downloadFromArgv(['app', '--add-download=https://example.com/a.zip']), 'https://example.com/a.zip');
});

test('native host launches a stopped app process and submits a task without user configuration', { timeout: 30000 }, async () => {
  const directory = process.env.LOCALAPPDATA;
  const dataDirectory = path.join(directory, 'FastDownload');
  const configPath = path.join(dataDirectory, 'native-host.json');
  const hostPath = path.resolve(__dirname, '..', 'native-host', 'FastDownloadNativeHost.exe');
  const fixture = path.resolve(__dirname, 'native-fixture.cjs');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fastdownload-native-test-'));
  const output = path.join(temp, 'received.json');
  fs.mkdirSync(dataDirectory, { recursive: true });
  const existed = fs.existsSync(configPath);
  const previous = existed ? fs.readFileSync(configPath) : null;
  const port = 18765;
  fs.writeFileSync(configPath, JSON.stringify({
    appPath: process.execPath,
    appArguments: [fixture, output],
    bridgePort: port,
    bridgeToken: 'native-test-token',
  }));
  try {
    const health = await invokeNative(hostPath, { action: 'health' });
    assert.equal(health.ok, true);
    assert.equal(health.native, true);
    assert.equal(health.appRunning, false);
    const result = await invokeNative(hostPath, {
      action: 'add',
      url: 'https://example.com/native-test.bin',
      filename: '',
      referrer: 'https://example.com/',
    }, 25000);
    assert.equal(result.ok, true);
    assert.equal(result.native, true);
    assert.equal(result.launched, true);
    assert.equal(result.task.id, 'native-fixture');
    const received = JSON.parse(fs.readFileSync(output, 'utf8'));
    assert.equal(received.body.url, 'https://example.com/native-test.bin');
    assert.equal(received.body.referrer, 'https://example.com/');
    assert.equal(received.argv.includes('--native-wake'), true);
  } finally {
    if (existed) fs.writeFileSync(configPath, previous);
    else fs.rmSync(configPath, { force: true });
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

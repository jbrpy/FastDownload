const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { isHttpUrl } = require('./utils.cjs');

const HOST_NAME = 'com.fastdownload.native_host';
const STABLE_EXTENSION_ID = 'hbagnanoabclckjkodppchoganmalkgf';
const KNOWN_EXTENSION_IDS = [STABLE_EXTENSION_ID, 'cfcmjdalbjjjnpkhcaepnonfenkmdbno'];

function dataDirectory(app) {
  const local = process.env.LOCALAPPDATA || path.join(app.getPath('appData'), '..', 'Local');
  return path.join(local, 'FastDownload');
}

function registerIntegration(app, store) {
  const directory = dataDirectory(app);
  fs.mkdirSync(directory, { recursive: true });
  const settings = store.getSettings();
  const hostSource = app.isPackaged
    ? path.join(process.resourcesPath, 'native-host', 'FastDownloadNativeHost.exe')
    : path.join(app.getAppPath(), 'native-host', 'FastDownloadNativeHost.exe');
  const hostPath = path.join(directory, 'FastDownloadNativeHost.exe');
  if (path.resolve(hostSource) !== path.resolve(hostPath)) fs.copyFileSync(hostSource, hostPath);
  const applicationPath = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  const manifestPath = path.join(directory, 'native-host-manifest.json');
  const configPath = path.join(directory, 'native-host.json');
  const config = {
    appPath: applicationPath,
    appArguments: app.isPackaged ? [] : [app.getAppPath()],
    bridgePort: settings.bridgePort,
    bridgeToken: settings.bridgeToken,
    updatedAt: Date.now(),
  };
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
  const manifest = {
    name: HOST_NAME,
    description: 'FastDownload browser download bridge',
    path: hostPath,
    type: 'stdio',
    allowed_origins: KNOWN_EXTENSION_IDS.map((id) => `chrome-extension://${id}/`),
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  for (const browser of ['Microsoft\\Edge', 'Google\\Chrome']) {
    const key = `HKCU\\Software\\${browser}\\NativeMessagingHosts\\${HOST_NAME}`;
    const result = spawnSync('reg.exe', ['add', key, '/ve', '/t', 'REG_SZ', '/d', manifestPath, '/f'], {
      windowsHide: true,
      encoding: 'utf8',
    });
    if (result.error || result.status !== 0) console.error('Native messaging registration failed:', result.error || result.stderr);
  }
  try {
    if (!app.isPackaged && process.defaultApp) app.setAsDefaultProtocolClient('fastdownload', process.execPath, [app.getAppPath()]);
    else if (process.env.PORTABLE_EXECUTABLE_FILE) app.setAsDefaultProtocolClient('fastdownload', process.env.PORTABLE_EXECUTABLE_FILE);
    else app.setAsDefaultProtocolClient('fastdownload');
  } catch (error) { console.error('Protocol registration failed:', error); }
  return { manifestPath, configPath, hostPath };
}

function refreshNativeConfig(app, store) {
  try { registerIntegration(app, store); } catch (error) { console.error('Native integration refresh failed:', error); }
}

function downloadFromArgv(argv) {
  for (const argument of argv || []) {
    if (String(argument).startsWith('--add-download=')) {
      const value = String(argument).slice('--add-download='.length);
      if (isHttpUrl(value)) return value;
    }
    if (String(argument).startsWith('fastdownload://')) {
      try {
        const protocol = new URL(String(argument));
        const value = protocol.searchParams.get('url');
        if (value && isHttpUrl(value)) return value;
      } catch { /* ignore malformed protocol URL */ }
    }
  }
  return '';
}

module.exports = { HOST_NAME, STABLE_EXTENSION_ID, registerIntegration, refreshNativeConfig, downloadFromArgv };

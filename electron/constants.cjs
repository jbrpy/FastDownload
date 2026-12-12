const DEFAULT_MIRRORS = [
  { id: 'direct', name: '直连', prefix: '', enabled: true, builtin: true },
  { id: 'ghfast', name: 'GHFast', prefix: 'https://ghfast.top/', enabled: true, builtin: true },
  { id: 'ghproxy', name: 'GH Proxy', prefix: 'https://gh-proxy.com/', enabled: true, builtin: true },
  { id: 'ghproxy-net', name: 'GHProxy Net', prefix: 'https://ghproxy.net/', enabled: true, builtin: true },
  { id: 'moeyy', name: 'Moeyy', prefix: 'https://github.moeyy.xyz/', enabled: true, builtin: true },
];

const DEFAULT_TEST_URL = 'https://github.com/BurntSushi/ripgrep/releases/download/14.1.1/ripgrep-14.1.1-x86_64-pc-windows-msvc.zip';

const DEFAULT_PROXIES = [
  { id: 'system', name: '系统代理', type: 'system', server: '', enabled: true, builtin: true },
  { id: 'direct', name: '直连（不使用代理）', type: 'direct', server: '', enabled: true, builtin: true },
];

const DEFAULT_SETTINGS = {
  downloadPath: '',
  maxThreads: 256,
  maxConnections: 32,
  concurrentTasks: 1,
  minChunkSize: 1048576,
  speedTestBytes: 131072,
  speedTestTimeout: 6500,
  mirrorMode: 'auto',
  selectedMirror: 'direct',
  mirrors: DEFAULT_MIRRORS,
  mirrorResults: {},
  lastMirrorTestAt: 0,
  defaultTestUrl: DEFAULT_TEST_URL,
  proxyMode: 'auto',
  selectedProxy: 'system',
  proxies: DEFAULT_PROXIES,
  notifications: true,
  autoStart: false,
  bridgeEnabled: true,
  bridgePort: 17683,
  bridgeToken: '',
  theme: 'dark',
  accent: 'violet',
  animations: true,
  particles: true,
  reduceTransparency: false,
  verifyChecksum: false,
};

module.exports = { DEFAULT_MIRRORS, DEFAULT_SETTINGS, DEFAULT_TEST_URL, DEFAULT_PROXIES };

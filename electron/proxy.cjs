const ALLOWED_SCHEMES = ['http', 'https', 'socks', 'socks4', 'socks5'];

function normalizeProxyServer(raw) {
  const value = String(raw || '').trim();
  if (!value) return null;
  const match = value.match(/^([a-z0-9]+):\/\/(.+)$/i);
  const scheme = match ? match[1].toLowerCase() : 'http';
  if (!ALLOWED_SCHEMES.includes(scheme)) return null;
  const rest = (match ? match[2] : value).replace(/\/+$/, '');
  if (rest.includes('/')) return null;
  const separator = rest.lastIndexOf(':');
  if (separator <= 0) return null;
  const host = rest.slice(0, separator).replace(/^\[|\]$/g, '');
  const port = Number(rest.slice(separator + 1));
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { scheme, host, port };
}

function proxyRulesFor(server) {
  const parsed = normalizeProxyServer(server);
  if (!parsed) return '';
  const authority = `${parsed.host}:${parsed.port}`;
  if (parsed.scheme.startsWith('socks')) {
    const scheme = parsed.scheme === 'socks' ? 'socks5' : parsed.scheme;
    return `${scheme}=${authority}`;
  }
  return `http=${authority};https=${authority}`;
}

/**
 * Translate the persisted proxy strategy into an Electron session proxy config.
 * Kept free of Electron imports so it can be unit-tested.
 */
function buildProxyConfig(settings) {
  if (!settings || settings.proxyMode !== 'fixed') return { mode: 'system' };
  const list = Array.isArray(settings.proxies) ? settings.proxies : [];
  const selected = list.find((proxy) => proxy && proxy.id === settings.selectedProxy && proxy.enabled !== false);
  if (!selected || selected.type === 'system') return { mode: 'system' };
  if (selected.type === 'direct') return { mode: 'direct' };
  const rules = proxyRulesFor(selected.server);
  if (!rules) return { mode: 'system' };
  return {
    mode: 'fixed_servers',
    proxyRules: rules,
    proxyBypassRules: '<local>,127.0.0.1,localhost',
  };
}

function describeProxy(settings) {
  if (!settings || settings.proxyMode !== 'fixed') return '自动（跟随系统代理）';
  const list = Array.isArray(settings.proxies) ? settings.proxies : [];
  const selected = list.find((proxy) => proxy && proxy.id === settings.selectedProxy);
  if (!selected) return '自动（跟随系统代理）';
  if (selected.type === 'direct') return '直连';
  if (selected.type === 'system') return '系统代理';
  return `${selected.name}（${selected.server}）`;
}

async function applyProxy(settings, electronSession) {
  if (!electronSession) return { mode: 'system' };
  const config = buildProxyConfig(settings);
  await electronSession.setProxy(config);
  return config;
}

module.exports = { buildProxyConfig, describeProxy, normalizeProxyServer, proxyRulesFor, applyProxy };

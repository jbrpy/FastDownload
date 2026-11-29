const path = require('node:path');
const crypto = require('node:crypto');

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number(value) || min));
}

function sanitizeFilename(input = 'download') {
  const decoded = safeDecode(input).replace(/\\/g, '/').split('/').pop() || 'download';
  const cleaned = decoded.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/[. ]+$/g, '').trim();
  return (cleaned || 'download').slice(0, 180);
}

function safeDecode(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

function filenameFromDisposition(disposition) {
  if (!disposition) return '';
  const utf8 = disposition.match(/filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/i);
  if (utf8) return sanitizeFilename(utf8[1].trim().replace(/^"|"$/g, ''));
  const normal = disposition.match(/filename\s*=\s*(?:"([^"]+)"|([^;]+))/i);
  return normal ? sanitizeFilename((normal[1] || normal[2]).trim()) : '';
}

function filenameFromUrl(input) {
  try {
    const url = new URL(input);
    const name = sanitizeFilename(url.pathname.split('/').filter(Boolean).pop() || 'download');
    return name.includes('.') ? name : `${name}.bin`;
  } catch {
    return `download-${Date.now()}.bin`;
  }
}

function parseContentRange(value) {
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(value || '');
  if (!match) return null;
  return { start: Number(match[1]), end: Number(match[2]), total: match[3] === '*' ? null : Number(match[3]) };
}

function createSegments(total, requestedThreads = 256, minChunkSize = 1048576) {
  if (!Number.isSafeInteger(total) || total <= 0) return [];
  const bySize = Math.max(1, Math.ceil(total / Math.max(1, minChunkSize)));
  const count = Math.min(clamp(requestedThreads, 1, 256), bySize, total);
  const size = Math.ceil(total / count);
  const segments = [];
  for (let index = 0, start = 0; start < total; index += 1, start += size) {
    const end = Math.min(total - 1, start + size - 1);
    segments.push({ index, start, end, downloaded: 0 });
  }
  return segments;
}

function uniqueFilename(filePath) {
  const extension = path.extname(filePath);
  const base = filePath.slice(0, filePath.length - extension.length);
  return (index) => index === 0 ? filePath : `${base} (${index})${extension}`;
}

function id() {
  return crypto.randomUUID();
}

function isHttpUrl(value) {
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
}

function isGitHubUrl(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === 'github.com' || host.endsWith('.github.com') || host === 'raw.githubusercontent.com' || host === 'gist.githubusercontent.com';
  } catch { return false; }
}

function releaseAssetFilename(value) {
  try {
    const parsed = new URL(value);
    const disposition = parsed.searchParams.get('response-content-disposition')
      || parsed.searchParams.get('rscd')
      || '';
    const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
    if (!match) return '';
    return decodeURIComponent(match[1].replaceAll('+', ' ')).trim();
  } catch {
    return '';
  }
}

function normalizeDownloadUrl(value, referrer = '') {
  try {
    const parsed = new URL(value);
    if (parsed.hostname.toLowerCase() !== 'release-assets.githubusercontent.com') return value;
    const filename = releaseAssetFilename(value);
    if (!filename) return value;
    const source = new URL(referrer);
    if (!['github.com', 'www.github.com'].includes(source.hostname.toLowerCase())) return value;
    const match = /^\/([^/]+)\/([^/]+)\/releases\/(?:tag|expanded_assets)\/([^/]+)\/?$/.exec(source.pathname);
    if (!match) return value;
    return `https://github.com/${match[1]}/${match[2]}/releases/download/${match[3]}/${encodeURIComponent(filename)}`;
  } catch {
    return value;
  }
}

function publicTask(task) {
  if (!task) return null;
  const { controllers, ...safe } = task;
  return safe;
}

module.exports = {
  clamp,
  sanitizeFilename,
  filenameFromDisposition,
  filenameFromUrl,
  parseContentRange,
  createSegments,
  uniqueFilename,
  id,
  isHttpUrl,
  isGitHubUrl,
  normalizeDownloadUrl,
  publicTask,
};

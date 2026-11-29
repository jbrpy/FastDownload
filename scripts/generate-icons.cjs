const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}
function insidePolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]; const [xj, yj] = points[j];
    if (((yi > y) !== (yj > y)) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function smoothstep(a, b, value) { const t = Math.max(0, Math.min(1, (value - a) / (b - a))); return t * t * (3 - 2 * t); }
function createIcon(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const bolt = [[.57,.15],[.29,.52],[.46,.52],[.37,.84],[.73,.41],[.54,.41]];
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x += 1) {
      const nx = (x + .5) / size; const ny = (y + .5) / size;
      const offset = y * (size * 4 + 1) + 1 + x * 4;
      const qx = Math.max(Math.abs(nx - .5) - .32, 0); const qy = Math.max(Math.abs(ny - .5) - .32, 0);
      const distance = Math.hypot(qx, qy) - .15;
      const alpha = 1 - smoothstep(-1 / size, 1 / size, distance);
      const gradient = Math.min(1, Math.max(0, (nx + ny) / 2));
      let r = 150 - gradient * 65; let g = 133 - gradient * 75; let b = 255 - gradient * 35;
      const shine = Math.max(0, 1 - Math.hypot(nx - .2, ny - .12) * 1.4) * 18;
      r += shine; g += shine; b += shine;
      if (insidePolygon(nx, ny, bolt)) {
        const edgeLight = .92 + (1 - ny) * .08;
        r = 255 * edgeLight; g = 255 * edgeLight; b = 255;
      }
      raw[offset] = Math.max(0, Math.min(255, Math.round(r)));
      raw[offset + 1] = Math.max(0, Math.min(255, Math.round(g)));
      raw[offset + 2] = Math.max(0, Math.min(255, Math.round(b)));
      raw[offset + 3] = Math.round(alpha * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'extension', 'icons'), { recursive: true });
fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
for (const size of [16, 32, 48, 128]) fs.writeFileSync(path.join(root, 'extension', 'icons', `icon${size}.png`), createIcon(size));
fs.writeFileSync(path.join(root, 'assets', 'icon.png'), createIcon(512));
console.log('Generated application and extension icons.');

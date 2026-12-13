/* Generates PWA icons as real PNGs without any image dependency.
   Draws a dark rounded tile with a gold rising-trend mark, supersampled 2x
   for smooth edges. Run with: node scripts/generate-icons.js            */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(OUT, { recursive: true });

const BG = [11, 18, 32];          // #0b1220
const BG_EDGE = [7, 11, 19];      // #070b13
const GOLD = [232, 182, 76];      // #e8b64c
const GOLD_SOFT = [255, 214, 130];

function colorAt(x, y, size) {
  // normalized coordinates in [0,1]
  const u = x / size;
  const v = y / size;

  // Compose background + icon shapes at supersampled resolution.
  let r = BG[0], g = BG[1], b = BG[2];
  let a = 255;

  // Vertical subtle gradient
  const t = v;
  r = Math.round(BG_EDGE[0] + (BG[0] - BG_EDGE[0]) * t);
  g = Math.round(BG_EDGE[1] + (BG[1] - BG_EDGE[1]) * t);
  b = Math.round(BG_EDGE[2] + (BG[2] - BG_EDGE[2]) * t);

  // Rounded square mask (radius 22%)
  const radius = 0.22;
  const dx = Math.max(radius - u, u - (1 - radius), 0);
  const dy = Math.max(radius - v, v - (1 - radius), 0);
  if (Math.sqrt(dx * dx + dy * dy) > radius) {
    return [0, 0, 0, 0];
  }

  // Soft inner glow behind the mark
  const cx = 0.5, cy = 0.55;
  const dist = Math.hypot(u - cx, v - cy);
  const glow = Math.max(0, 1 - dist / 0.42) * 0.16;
  r = Math.min(255, r + GOLD[0] * glow);
  g = Math.min(255, g + GOLD[1] * glow);
  b = Math.min(255, b + GOLD[2] * glow);

  // Trend line: points p0..p4 (normalized), width ~0.052
  const pts = [
    [0.26, 0.68],
    [0.42, 0.54],
    [0.55, 0.62],
    [0.75, 0.35]
  ];
  const width = 0.05;
  let onLine = false;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[i + 1];
    const vx = x2 - x1, vy = y2 - y1;
    const wx = u - x1, wy = v - y1;
    const segLen = vx * vx + vy * vy;
    let s = segLen ? (wx * vx + wy * vy) / segLen : 0;
    s = Math.max(0, Math.min(1, s));
    const px = x1 + vx * s, py = y1 + vy * s;
    if (Math.hypot(u - px, v - py) <= width) { onLine = true; break; }
  }

  // Arrow head near the last point
  const [ax, ay] = pts[pts.length - 1];
  const headW = 0.11;
  const headH = 0.13;
  if (u >= ax - 0.005 && u <= ax + headW && v >= ay - 0.02 && v <= ay + headH) {
    // two short strokes forming an arrow corner
    const d1 = Math.abs((v - ay) - (u - ax) * 0.0);
    const armLen = 0.11;
    const armW = 0.045;
    const inH = u >= ax + headW - 0.02 && v <= ay + armLen;
    const inV = v >= ay + armLen - 0.02 && u <= ax + headW;
    if ((inH || inV) && d1 <= headH) onLine = true;
  }

  if (onLine) {
    r = GOLD[0]; g = GOLD[1]; b = GOLD[2];
  }

  // Small highlight dot
  if (Math.hypot(u - 0.73, v - 0.31) <= 0.028) {
    r = GOLD_SOFT[0]; g = GOLD_SOFT[1]; b = GOLD_SOFT[2];
  }

  return [r, g, b, a];
}

function render(size, supersample = 2) {
  const S = size * supersample;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let sy = 0; sy < supersample; sy++) {
        for (let sx = 0; sx < supersample; sx++) {
          const px = (x * supersample + sx + 0.5) / S;
          const py = (y * supersample + sy + 0.5) / S;
          const [cr, cg, cb, ca] = colorAt(px * size, py * size, size);
          r += cr * ca; g += cg * ca; b += cb * ca; a += ca;
          n++;
        }
      }
      const i = (y * size + x) * 4;
      if (a > 0) {
        buf[i] = Math.round(r / a);
        buf[i + 1] = Math.round(g / a);
        buf[i + 2] = Math.round(b / a);
        buf[i + 3] = Math.round(a / n);
      } else {
        buf[i] = buf[i + 1] = buf[i + 2] = buf[i + 3] = 0;
      }
    }
  }
  return buf;
}

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })());
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function png(size) {
  const pixels = render(size);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const sizes = [192, 512];
for (const s of sizes) {
  const file = path.join(OUT, `icon-${s}.png`);
  fs.writeFileSync(file, png(s));
  console.log('wrote', path.relative(process.cwd(), file), fs.statSync(file).size + ' bytes');
}

// Maskable variant: same artwork but with extra padding inside the safe zone.
// Rendered by drawing the icon into a slightly smaller centre on a solid tile.
function maskable(size) {
  const inner = png(Math.round(size * 0.78));
  const raw = render(size, 1); // base with solid fill for corners
  const buf = Buffer.alloc(size * size * 4);
  const offset = Math.round((size - Math.round(size * 0.78)) / 2);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // Solid background (no transparency) for maskable safe zone.
      buf[i] = BG[0]; buf[i + 1] = BG[1]; buf[i + 2] = BG[2]; buf[i + 3] = 255;
      const ix = x - offset;
      const iy = y - offset;
      const is = Math.round(size * 0.78);
      if (ix >= 0 && iy >= 0 && ix < is && iy < is) {
        const si = (iy * is + ix) * 4;
        const a = inner[si + 3] / 255;
        if (a > 0) {
          buf[i] = Math.round(inner[si] * a + BG[0] * (1 - a));
          buf[i + 1] = Math.round(inner[si + 1] * a + BG[1] * (1 - a));
          buf[i + 2] = Math.round(inner[si + 2] * a + BG[2] * (1 - a));
        }
      }
    }
  }
  // Encode
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const stride = size * 4;
  const rawbuf = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    rawbuf[y * (stride + 1)] = 0;
    buf.copy(rawbuf, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(rawbuf, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const mfile = path.join(OUT, 'icon-maskable-512.png');
fs.writeFileSync(mfile, maskable(512));
console.log('wrote', path.relative(process.cwd(), mfile), fs.statSync(mfile).size + ' bytes');

// Favicon as SVG, matching the raster art direction.
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0b1220"/>
      <stop offset="1" stop-color="#070b13"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#bg)"/>
  <path d="M16 44 L27 33 L36 40 L48 22" fill="none" stroke="#e8b64c" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M48 22 L48 33 M48 22 L37 22" fill="none" stroke="#e8b64c" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="47" cy="21" r="2.6" fill="#ffd682"/>
</svg>`;
fs.writeFileSync(path.join(OUT, 'favicon.svg'), favicon);
console.log('wrote public/icons/favicon.svg');

// OG/social preview image can reuse the 512 icon.

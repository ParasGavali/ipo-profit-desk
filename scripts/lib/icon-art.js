/*
 * Shared icon artwork for the PWA and the Android launcher.
 *
 * Everything is drawn procedurally and encoded as PNG with zlib, so the
 * project needs no image dependency and the icons are reproducible.
 */

const fs = require('fs');
const zlib = require('zlib');

const BG = [11, 18, 32];          // #0b1220
const BG_EDGE = [7, 11, 19];      // #070b13
const GOLD = [232, 182, 76];      // #e8b64c
const GOLD_SOFT = [255, 214, 130];

function colorAt(u, v) {
  // Compose background + icon shapes. u,v are normalized [0,1].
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

  // Trend line: points p0..p4 (normalized), width ~0.05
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
    const d1 = Math.abs((v - ay) - (u - ax) * 0.0);
    const armLen = 0.11;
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
          const [cr, cg, cb, ca] = colorAt(px, py);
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

/** Crop the rounded-square art to a circle for Android's round icon. */
function roundBuffer(size, supersample = 2) {
  const pixels = render(size, supersample);
  const r = size / 2;
  const samples = supersample * supersample;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Supersample the circle edge for a clean silhouette.
      let cover = 0;
      for (let sy = 0; sy < supersample; sy++) {
        for (let sx = 0; sx < supersample; sx++) {
          const px = x + (sx + 0.5) / supersample;
          const py = y + (sy + 0.5) / supersample;
          if (Math.hypot(px - r, py - r) <= r) cover += 1;
        }
      }
      const alpha = cover / samples;
      const i = (y * size + x) * 4;
      pixels[i + 3] = Math.round(pixels[i + 3] * alpha);
    }
  }
  return pixels;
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
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/** Encode an RGBA pixel buffer as a PNG. */
function encodePng(pixels, size) {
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
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function png(size) {
  return encodePng(render(size), size);
}

function roundPng(size) {
  return encodePng(roundBuffer(size), size);
}

/** Maskable variant: artwork padded inside the safe zone on a solid tile. */
function maskablePng(size) {
  const inner = png(Math.round(size * 0.78));
  const src = render(size, 1);
  const buf = Buffer.alloc(size * size * 4);
  const offset = Math.round((size - Math.round(size * 0.78)) / 2);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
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
  return encodePng(buf, size);
}

function writePng(file, buffer) {
  fs.mkdirSync(require('path').dirname(file), { recursive: true });
  fs.writeFileSync(file, buffer);
}

module.exports = {
  BG,
  BG_EDGE,
  GOLD,
  GOLD_SOFT,
  colorAt,
  render,
  encodePng,
  png,
  roundPng,
  maskablePng,
  writePng
};

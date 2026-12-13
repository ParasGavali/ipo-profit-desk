/* Generates PWA icons as real PNGs without any image dependency.
   Draws a dark rounded tile with a gold rising-trend mark, supersampled 2x
   for smooth edges. Run with: node scripts/generate-icons.js            */

const fs = require('fs');
const path = require('path');
const art = require('./lib/icon-art');

const OUT = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(OUT, { recursive: true });

for (const size of [192, 512]) {
  const file = path.join(OUT, `icon-${size}.png`);
  art.writePng(file, art.png(size));
  console.log('wrote', path.relative(process.cwd(), file), fs.statSync(file).size + ' bytes');
}

// Maskable variant: same artwork but with extra padding inside the safe zone.
const mfile = path.join(OUT, 'icon-maskable-512.png');
art.writePng(mfile, art.maskablePng(512));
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

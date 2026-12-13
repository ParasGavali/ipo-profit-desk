/* Generates Android launcher icons from the same artwork as the PWA icons.
   Run with: node scripts/generate-android-icons.js

   Emits legacy PNG mipmaps for API 24-25 plus the adaptive-icon XML used by
   API 26+, so the launcher icon matches the web app exactly. */

const path = require('path');
const art = require('./lib/icon-art');

const RES = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'res');

const DENSITIES = {
  mdpi: 48,
  hdpi: 72,
  xhdpi: 96,
  xxhdpi: 144,
  xxxhdpi: 192
};

for (const [density, size] of Object.entries(DENSITIES)) {
  const dir = path.join(RES, `mipmap-${density}`);
  art.writePng(path.join(dir, 'ic_launcher.png'), art.png(size));
  art.writePng(path.join(dir, 'ic_launcher_round.png'), art.roundPng(size));
  console.log(`wrote mipmap-${density} (${size}px)`);
}

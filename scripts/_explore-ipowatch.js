const fs = require('fs');
const html = fs.readFileSync('C:/Users/Paras Gavali/AppData/Local/Temp/opencode/ipo-src/ipo360-past.html', 'utf8');
const marker = '"name":"Nityas Gems IPO"';
const idx = html.indexOf(marker);
console.log('marker at', idx);
// find enclosing array
let start = html.lastIndexOf('[', idx);
let depth = 0, inStr = false, esc = false, end = -1;
for (let j = start; j < html.length; j++) {
  const c = html[j];
  if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; }
  else { if (c === '"') inStr = true; else if (c === '[') depth++; else if (c === ']') { depth--; if (depth === 0) { end = j; break; } } }
}
console.log('array', start, end, 'len', end - start);
let raw = html.slice(start, end + 1);
console.log('sample', JSON.stringify(raw.slice(0, 500)));
try {
  const arr = JSON.parse(raw);
  console.log('count', arr.length, 'keys', Object.keys(arr[0] || {}).join(','));
  console.log(arr.slice(0, 8));
  const dates = arr.map((o) => o.date + ' ' + o.year);
  console.log('years', [...new Set(arr.map((o) => o.year))]);
  console.log('first/last dates', dates.slice(0, 5), dates.slice(-5));
} catch (e) { console.log('err', e.message); }

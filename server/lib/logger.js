'use strict';

const levels = { error: 0, warn: 1, info: 2, debug: 3 };
const configured = levels[process.env.LOG_LEVEL] ?? levels.info;

function stamp() {
  return new Date().toISOString();
}

function write(level, message, meta) {
  if (levels[level] > configured) return;
  const payload = meta === undefined ? '' : ' ' + safe(meta);
  const line = `[${stamp()}] ${level.toUpperCase()} ${message}${payload}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

function safe(meta) {
  try {
    const clone = { ...meta };
    for (const key of Object.keys(clone)) {
      if (/key|secret|token|password|authorization/i.test(key)) clone[key] = '[redacted]';
    }
    return JSON.stringify(clone);
  } catch {
    return '[unserialisable]';
  }
}

module.exports = {
  error: (m, meta) => write('error', m, meta),
  warn: (m, meta) => write('warn', m, meta),
  info: (m, meta) => write('info', m, meta),
  debug: (m, meta) => write('debug', m, meta)
};

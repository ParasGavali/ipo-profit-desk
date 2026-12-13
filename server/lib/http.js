'use strict';

const env = require('../config/env');
const logger = require('./logger');

class HttpError extends Error {
  constructor(message, { status, url, body } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

const USER_AGENT =
  'IPOProfitDesk/1.0 (+https://github.com/; data aggregation with attribution; contact via repository)';

async function request(url, options = {}) {
  const {
    timeout = env.httpTimeoutMs,
    retries = 1,
    headers = {},
    method = 'GET',
    body
  } = options;

  let attempt = 0;
  let lastError;

  while (attempt <= retries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    attempt += 1;
    try {
      const res = await fetch(url, {
        method,
        body,
        signal: controller.signal,
        headers: {
          'user-agent': USER_AGENT,
          accept: 'application/json,text/plain,*/*',
          ...headers
        }
      });
      clearTimeout(timer);
      const text = await res.text();
      if (!res.ok) {
        throw new HttpError(`HTTP ${res.status} from ${url}`, {
          status: res.status,
          url,
          body: text.slice(0, 500)
        });
      }
      let data = text;
      const type = res.headers.get('content-type') || '';
      if (type.includes('json') || /^[\s]*[{[]/.test(text)) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }
      return { data, status: res.status, headers: res.headers, url };
    } catch (err) {
      clearTimeout(timer);
      lastError = err.name === 'AbortError' ? new HttpError(`Timeout after ${timeout}ms: ${url}`, { url }) : err;
      if (attempt <= retries) {
        logger.warn('HTTP retry', { url, attempt, error: lastError.message });
        await delay(350 * attempt);
      }
    }
  }
  throw lastError;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { request, HttpError, delay };

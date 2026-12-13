'use strict';

const env = require('../config/env');
const logger = require('../lib/logger');

function notFound(req, res) {
  res.status(404).json({ error: 'Not found', path: req.path });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) logger.error('Request failed', { path: req.path, method: req.method, error: err.message });
  const body = {
    error: status >= 500 && env.isProd ? 'Something went wrong. Please try again.' : err.message,
    code: err.code || undefined
  };
  if (err.details) body.details = err.details;
  res.status(status).json(body);
}

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = { notFound, errorHandler, asyncHandler };

'use strict';

const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const env = require('../config/env');

function adminConfigured() {
  return Boolean(env.adminPasswordHash && env.jwtSecret);
}

function signToken(username) {
  return jwt.sign({ sub: username, role: 'admin' }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
    issuer: 'ipo-profit-desk'
  });
}

function signUserToken(accountId) {
  return jwt.sign({ sub: String(accountId), role: 'user' }, env.jwtSecret, {
    expiresIn: env.accountTokenExpiresIn,
    issuer: 'ipo-profit-desk'
  });
}

function requireUser(req, res, next) {
  if (!env.jwtSecret) {
    return res.status(503).json({ error: 'Accounts are not configured. Set JWT_SECRET on the server.' });
  }
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Sign in with your 4-digit code.' });
  try {
    const payload = jwt.verify(token, env.jwtSecret, { issuer: 'ipo-profit-desk' });
    if (payload.role !== 'user') throw new Error('wrong role');
    req.accountId = payload.sub;
    return next();
  } catch {
    return res.status(401).json({ error: 'Session expired or invalid. Sign in again.' });
  }
}

async function verifyCredentials(username, password) {
  if (!adminConfigured()) {
    const err = new Error('Admin access is not configured on this server.');
    err.status = 503;
    throw err;
  }
  if (String(username || '') !== env.adminUsername) return false;
  return bcrypt.compare(String(password || ''), env.adminPasswordHash);
}

function requireAdmin(req, res, next) {
  if (!adminConfigured()) {
    return res.status(503).json({ error: 'Admin access is not configured. Set ADMIN_PASSWORD_HASH and JWT_SECRET.' });
  }
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Authentication required.' });
  try {
    const payload = jwt.verify(token, env.jwtSecret, { issuer: 'ipo-profit-desk' });
    if (payload.role !== 'admin') throw new Error('wrong role');
    req.admin = { username: payload.sub };
    return next();
  } catch {
    return res.status(401).json({ error: 'Session expired or invalid. Sign in again.' });
  }
}

module.exports = { adminConfigured, signToken, signUserToken, verifyCredentials, requireAdmin, requireUser };

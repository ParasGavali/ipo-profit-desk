'use strict';

const mongoose = require('mongoose');
const env = require('../config/env');
const logger = require('../lib/logger');

let connecting = null;

async function connect(uri = env.mongoUri, dbName = env.mongoDbName) {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  if (connecting) return connecting;

  if (!uri) {
    throw new Error('MONGODB_URI is not set. Copy .env.example to .env and add your MongoDB Atlas connection string.');
  }

  mongoose.set('strictQuery', true);
  connecting = mongoose
    .connect(uri, {
      dbName,
      serverSelectionTimeoutMS: 10000,
      maxPoolSize: 10,
      minPoolSize: 0,
      autoIndex: true
    })
    .then(() => {
      logger.info('MongoDB connected', { db: mongoose.connection.name });
      return mongoose.connection;
    })
    .catch((err) => {
      connecting = null;
      throw err;
    });

  return connecting;
}

async function disconnect() {
  connecting = null;
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}

function state() {
  const map = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  return {
    status: map[mongoose.connection.readyState] || 'unknown',
    readyState: mongoose.connection.readyState,
    db: mongoose.connection.name || null,
    host: mongoose.connection.host || null
  };
}

async function ping() {
  if (mongoose.connection.readyState !== 1) return { ok: false, error: 'not connected' };
  const started = Date.now();
  try {
    await mongoose.connection.db.admin().ping();
    return { ok: true, latencyMs: Date.now() - started };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

module.exports = { connect, disconnect, state, ping, mongoose };

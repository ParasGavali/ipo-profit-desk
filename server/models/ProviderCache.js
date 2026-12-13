'use strict';

const { Schema, model } = require('mongoose');

const ProviderCacheSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    provider: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: null },
    fetchedAt: { type: Date, default: Date.now, index: true },
    ttlMs: { type: Number, default: 0 },
    etag: { type: String, default: '' },
    lastError: { type: String, default: '' },
    lastErrorAt: { type: Date, default: null },
    hits: { type: Number, default: 0 }
  },
  { timestamps: true, minimize: false }
);

module.exports = model('ProviderCache', ProviderCacheSchema);

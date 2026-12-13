'use strict';

const { Schema, model } = require('mongoose');

const RefreshLogSchema = new Schema(
  {
    kind: { type: String, required: true, index: true },
    trigger: { type: String, default: 'manual' },
    status: { type: String, enum: ['running', 'success', 'partial', 'error'], default: 'running' },
    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date, default: null },
    durationMs: { type: Number, default: null },
    stats: { type: Schema.Types.Mixed, default: {} },
    errors: { type: [String], default: [] },
    message: { type: String, default: '' }
  },
  { timestamps: true, suppressReservedKeysWarning: true }
);

RefreshLogSchema.index({ startedAt: -1 });

module.exports = model('RefreshLog', RefreshLogSchema);

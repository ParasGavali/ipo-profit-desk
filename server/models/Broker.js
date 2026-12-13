'use strict';

const { Schema, model } = require('mongoose');

const BrokerSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, trim: true, index: true },
    name: { type: String, required: true, trim: true },
    sourceUrl: { type: String, required: true, trim: true },
    verifiedAt: { type: String, default: '' },
    notes: { type: [String], default: [] },
    delivery: { type: Schema.Types.Mixed, required: true },
    active: { type: Boolean, default: true },
    updatedBy: { type: String, default: 'system' }
  },
  { timestamps: true, minimize: false }
);

module.exports = model('Broker', BrokerSchema);

'use strict';

const { Schema, model } = require('mongoose');

const SettingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    value: { type: Schema.Types.Mixed, default: null },
    updatedBy: { type: String, default: 'system' }
  },
  { timestamps: true, minimize: false }
);

module.exports = model('Setting', SettingSchema);

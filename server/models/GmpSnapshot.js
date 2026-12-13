'use strict';

const { Schema, model } = require('mongoose');

/*
 * Append-only GMP history. Rows are only written when a provider actually
 * returns a new observation. History is never interpolated or invented.
 */
const GmpSnapshotSchema = new Schema(
  {
    slug: { type: String, required: true, index: true },
    price: { type: Number, required: true },
    percent: { type: Number, default: null },
    estimatedListingPrice: { type: Number, default: null },
    observedAt: { type: String, default: '' },
    source: { type: String, default: 'scrapers' },
    fetchedAt: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

GmpSnapshotSchema.index({ slug: 1, observedAt: -1 });
GmpSnapshotSchema.index({ slug: 1, fetchedAt: -1 });

module.exports = model('GmpSnapshot', GmpSnapshotSchema);

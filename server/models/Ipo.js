'use strict';

const { Schema, model } = require('mongoose');

const SourceSchema = new Schema(
  {
    name: { type: String, required: true },
    url: { type: String, default: '' },
    official: { type: Boolean, default: false }
  },
  { _id: false }
);

const GmpSourceSchema = new Schema(
  {
    name: { type: String, default: '' },
    url: { type: String, default: '' },
    price: { type: Number, default: null },
    percent: { type: Number, default: null },
    estimatedListingPrice: { type: Number, default: null },
    updatedAt: { type: String, default: '' }
  },
  { _id: false }
);

const IpoSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    board: { type: String, default: 'mainboard', index: true },
    offerType: { type: String, default: 'ipo', index: true },
    stage: { type: String, default: 'unknown', index: true },
    status: { type: String, default: '' },
    symbol: { type: String, default: '', index: true },
    bseScrip: { type: String, default: '' },
    isin: { type: String, default: '' },
    sector: { type: String, default: '' },

    openDate: { type: String, default: '' },
    closeDate: { type: String, default: '' },
    listingDate: { type: String, default: '' },
    allotmentDate: { type: String, default: '' },

    priceBandMin: { type: Number, default: null },
    priceBandMax: { type: Number, default: null },
    priceBand: { type: String, default: '' },
    issuePrice: { type: Number, default: null },
    lotSize: { type: Number, default: null },
    issueSizeCr: { type: Number, default: null },
    issueSizeDesc: { type: String, default: '' },
    faceValue: { type: Number, default: null },
    leadManagers: { type: String, default: '' },
    registrar: { type: String, default: '' },

    subscription: {
      overall: { type: Number, default: null },
      retail: { type: Number, default: null },
      nii: { type: Number, default: null },
      qib: { type: Number, default: null },
      employee: { type: Number, default: null },
      asOf: { type: String, default: '' },
      final: { type: Boolean, default: false },
      source: { type: String, default: '' }
    },

    listingGainPercent: { type: Number, default: null },
    listingPrice: { type: Number, default: null },
    listingGain: { type: Number, default: null },
    listingClose: { type: Number, default: null },
    cmp: { type: Number, default: null },
    cmpGainPercent: { type: Number, default: null },

    gmp: {
      price: { type: Number, default: null },
      percent: { type: Number, default: null },
      estimatedListingPrice: { type: Number, default: null },
      updatedAt: { type: String, default: '' },
      updatedAtLabel: { type: String, default: '' },
      source: { type: String, default: '' },
      fetchedAt: { type: Date, default: null },
      status: { type: String, default: 'unavailable' },
      sources: { type: [GmpSourceSchema], default: [] }
    },

    documents: {
      drhp: { type: String, default: '' },
      rhp: { type: String, default: '' },
      prospectus: { type: String, default: '' },
      sebi: { type: String, default: '' }
    },

    sources: { type: [SourceSchema], default: [] },
    officialLinks: { type: Schema.Types.Mixed, default: {} },

    verification: {
      status: { type: String, default: 'unverified' },
      checkedAt: { type: Date, default: null },
      notes: { type: String, default: '' }
    },

    dataSource: { type: String, default: 'ipos.markets' },
    sourceUpdatedAt: { type: String, default: '' },
    // Field-level provenance for figures supplied by scrapers, e.g.
    // { lotSize: { source, url, updatedAt }, listingPrice: {...} }.
    provenance: { type: Schema.Types.Mixed, default: {} },
    detailFetchedAt: { type: Date, default: null },
    // Non-fatal data-quality notes (for example an upstream calendar whose
    // stage contradicts its own dates). Never used to invent data.
    dataWarnings: { type: [String], default: [] },
    isSynthetic: { type: Boolean, default: false }
  },
  { timestamps: true, minimize: false }
);

IpoSchema.index({ stage: 1, openDate: -1 });
IpoSchema.index({ stage: 1, closeDate: -1 });
IpoSchema.index({ stage: 1, listingDate: -1 });
IpoSchema.index({ 'gmp.price': 1, 'gmp.percent': -1 });
IpoSchema.index({ openDate: 1 });
IpoSchema.index({ closeDate: 1 });
IpoSchema.index({ listingDate: 1 });
IpoSchema.index({ name: 'text', symbol: 'text' });

IpoSchema.methods.toPublic = function toPublic() {
  const o = this.toObject({ virtuals: false });
  delete o.__v;
  return o;
};

module.exports = model('Ipo', IpoSchema);

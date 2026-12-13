'use strict';

const { Schema, model } = require('mongoose');

/*
 * A 4-digit-code account. The code itself is never stored: only an HMAC of it.
 * Watchlist, saved scenarios and preferences are synced server-side so a user
 * can move between the web app and the Android wrapper.
 */
const AccountSchema = new Schema(
  {
    codeHash: { type: String, required: true, unique: true, index: true },
    watchlist: { type: [String], default: [] },
    scenarios: { type: [Schema.Types.Mixed], default: [] },
    prefs: { type: Schema.Types.Mixed, default: {} },
    lastSeenAt: { type: Date, default: null }
  },
  { timestamps: true, minimize: false }
);

AccountSchema.methods.toPublic = function toPublic() {
  return {
    id: String(this._id),
    watchlist: this.watchlist || [],
    scenarios: this.scenarios || [],
    prefs: this.prefs || {},
    createdAt: this.createdAt,
    lastSeenAt: this.lastSeenAt
  };
};

module.exports = model('Account', AccountSchema);

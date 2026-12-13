/*
 * Broker tariff defaults for equity-delivery charges.
 *
 * Verified against each broker's official tariff page on 2026-12-12.
 * Rates are decimal fractions. The IPO application/allotment leg is not a
 * secondary-market purchase, so buy-side charges are waived by the calculator
 * for IPO entries. The sell leg models a normal equity-delivery sale on the
 * listing day (or later).
 *
 * BSE transaction charges vary by scrip group. The standard A/B group rate is
 * used here; SME / illiquid groups can be higher. Administrators can edit a
 * broker record from the admin panel. Always show the source URL and the date
 * these figures were verified.
 */
'use strict';

const COMMON_GST = {
  rate: 0.18,
  onBrokerage: true,
  onExchange: true,
  onSebi: true,
  onIpft: true,
  onDp: true,
  onStamp: false,
  onStt: false
};

const brokers = [
  {
    id: 'groww',
    name: 'Groww',
    sourceUrl: 'https://groww.in/pricing',
    verifiedAt: '2026-12-12',
    notes: [
      'Delivery brokerage: lower of 0.1% or ₹20 per executed order, minimum ₹5.',
      'DP charge: CDSL ₹3.50 + Groww ₹16.50 = ₹20, plus 18% GST; sell side only.',
      'BSE transaction charges vary by scrip group; 0.00375% (A/B group) used here.'
    ],
    delivery: {
      brokerage: { type: 'percent', rate: 0.001, min: 5, max: 20 },
      stt: { buy: 0.001, sell: 0.001 },
      exchange: { NSE: 0.0000307, BSE: 0.0000375 },
      sebi: 0.000001,
      ipft: { NSE: 0.000000001, BSE: 0 },
      stampDuty: { buy: 0.00015, sell: 0 },
      dp: { sell: 20, gstIncluded: false },
      gst: COMMON_GST
    },
    active: true
  },
  {
    id: 'angel-one',
    name: 'Angel One',
    sourceUrl: 'https://www.angelone.in/pricing',
    verifiedAt: '2026-12-12',
    notes: [
      'Delivery brokerage: lower of 0.1% or ₹20 per executed order, minimum ₹5. The first-30-day onboarding discount is not modelled.',
      'DP charge: ₹20 + GST per ISIN on a delivery sell (CDSL ₹3.50 + Angel One ₹16.50).',
      'BSE transaction charges vary by scrip group; 0.00375% (A/B group) used here.'
    ],
    delivery: {
      brokerage: { type: 'percent', rate: 0.001, min: 5, max: 20 },
      stt: { buy: 0.001, sell: 0.001 },
      exchange: { NSE: 0.000030699, BSE: 0.0000375 },
      sebi: 0.000001,
      ipft: { NSE: 0.000000001, BSE: 0 },
      stampDuty: { buy: 0.00015, sell: 0 },
      dp: { sell: 20, gstIncluded: false },
      gst: COMMON_GST
    },
    active: true
  },
  {
    id: 'zerodha',
    name: 'Zerodha',
    sourceUrl: 'https://zerodha.com/charges/',
    verifiedAt: '2026-12-12',
    notes: [
      'Equity delivery brokerage is ₹0 for retail individual clients.',
      'DP charge is ₹15.34 per scrip on sell, inclusive of CDSL fee, Zerodha fee and GST.',
      'Delivery contract notes can attract a minimum ₹0.01 charge; not material to this estimate.'
    ],
    delivery: {
      brokerage: { type: 'zero' },
      stt: { buy: 0.001, sell: 0.001 },
      exchange: { NSE: 0.0000307, BSE: 0.0000375 },
      sebi: 0.000001,
      ipft: { NSE: 0.000000001, BSE: 0 },
      stampDuty: { buy: 0.00015, sell: 0 },
      dp: { sell: 15.34, gstIncluded: true },
      gst: {
        rate: 0.18,
        onBrokerage: true,
        onExchange: true,
        onSebi: true,
        onIpft: true,
        onDp: false,
        onStamp: false,
        onStt: false
      }
    },
    active: true
  },
  {
    id: 'upstox',
    name: 'Upstox',
    sourceUrl: 'https://upstox.com/brokerage-charges/',
    verifiedAt: '2026-12-12',
    notes: [
      'Equity delivery brokerage: ₹20 per executed order. IPO applications themselves are ₹0 brokerage.',
      'DP charge: ₹20 + GST per scrip per day on sell (CDSL ₹3.50 + Upstox ₹16.50).',
      'NSE transaction charge 0.00307% from 1 March 2026. BSE varies by scrip group; 0.00375% used here.'
    ],
    delivery: {
      brokerage: { type: 'flat', amount: 20 },
      stt: { buy: 0.001, sell: 0.001 },
      exchange: { NSE: 0.0000307, BSE: 0.0000375 },
      sebi: 0.000001,
      ipft: { NSE: 0.000000001, BSE: 0 },
      stampDuty: { buy: 0.00015, sell: 0 },
      dp: { sell: 20, gstIncluded: false },
      gst: COMMON_GST
    },
    active: true
  },
  {
    id: 'dhan',
    name: 'Dhan',
    sourceUrl: 'https://dhan.co/pricing/',
    verifiedAt: '2026-12-12',
    notes: [
      'Equity delivery and IPO brokerage is ₹0.',
      'DP transaction charge: ₹12.50 per instruction/ISIN + GST on a delivery sell.',
      'STT and stamp duty are rounded to the nearest rupee on Dhan contract notes; this calculator rounds to 2 decimals for comparison.'
    ],
    delivery: {
      brokerage: { type: 'zero' },
      stt: { buy: 0.001, sell: 0.001 },
      exchange: { NSE: 0.000030699, BSE: 0.0000375 },
      sebi: 0.000001,
      ipft: { NSE: 0.000000001, BSE: 0 },
      stampDuty: { buy: 0.00015, sell: 0 },
      dp: { sell: 12.5, gstIncluded: false },
      gst: COMMON_GST
    },
    active: true
  }
];

module.exports = { brokers, COMMON_GST };

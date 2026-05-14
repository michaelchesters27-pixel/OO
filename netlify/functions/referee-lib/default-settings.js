const DEFAULT_SETTINGS = {
  scannerCode: 'GOLD_REFEREE_V3',
  symbol: 'XAU/USD',
  timezone: 'Europe/London',

  refereeEnabled: true,
  runOutsideWindows: false,
  allowEventTriggersOutsideWindows: false,
  weekendScanning: false,

  window1Enabled: true,
  window1Start: '08:00',
  window1End: '11:00',
  window2Enabled: true,
  window2Start: '13:30',
  window2End: '16:00',

  scanIntervalMinutes: 15,
  scoreExpiryMinutes: 20,

  minBiasConfirm: 65,
  minPriorityConfirm: 65,
  neutralBand: 8,

  h1EmaFast: 20,
  h1EmaSlow: 50,
  m15EmaFast: 20,
  m15EmaSlow: 50,
  atrLength: 14,

  sweepLookbackCandles: 4,
  structureLookbackCandles: 24,
  expansionLookbackCandles: 8,
  asiaStart: '00:00',
  asiaEnd: '08:00',

  maxTrapRiskCaution: 62,
  maxTrapRiskBlock: 78,
  minPressureAgreement: 58,
  maxEntryDriftR: 0.75,
};

function clampInt(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function asBool(value, fallback = false) {
  if (value === true || value === 'true' || value === 'on' || value === 1 || value === '1') return true;
  if (value === false || value === 'false' || value === 'off' || value === 0 || value === '0') return false;
  return fallback;
}

function cleanTime(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const m = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const h = Math.max(0, Math.min(23, Number(m[1])));
  const min = Math.max(0, Math.min(59, Number(m[2])));
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function mergeSettings(stored = {}) {
  const merged = { ...DEFAULT_SETTINGS, ...(stored || {}) };

  merged.symbol = typeof merged.symbol === 'string' && merged.symbol.trim() ? merged.symbol.trim() : DEFAULT_SETTINGS.symbol;
  merged.timezone = typeof merged.timezone === 'string' && merged.timezone.trim() ? merged.timezone.trim() : (process.env.APP_TIMEZONE || DEFAULT_SETTINGS.timezone);

  merged.refereeEnabled = asBool(merged.refereeEnabled, DEFAULT_SETTINGS.refereeEnabled);
  merged.runOutsideWindows = asBool(merged.runOutsideWindows, DEFAULT_SETTINGS.runOutsideWindows);
  merged.allowEventTriggersOutsideWindows = asBool(merged.allowEventTriggersOutsideWindows, DEFAULT_SETTINGS.allowEventTriggersOutsideWindows);
  merged.weekendScanning = asBool(merged.weekendScanning, DEFAULT_SETTINGS.weekendScanning);
  merged.window1Enabled = asBool(merged.window1Enabled, DEFAULT_SETTINGS.window1Enabled);
  merged.window2Enabled = asBool(merged.window2Enabled, DEFAULT_SETTINGS.window2Enabled);

  merged.window1Start = cleanTime(merged.window1Start || merged.morningStart, DEFAULT_SETTINGS.window1Start);
  merged.window1End = cleanTime(merged.window1End || merged.morningEnd, DEFAULT_SETTINGS.window1End);
  merged.window2Start = cleanTime(merged.window2Start || merged.afternoonStart, DEFAULT_SETTINGS.window2Start);
  merged.window2End = cleanTime(merged.window2End || merged.afternoonEnd, DEFAULT_SETTINGS.window2End);
  merged.asiaStart = cleanTime(merged.asiaStart, DEFAULT_SETTINGS.asiaStart);
  merged.asiaEnd = cleanTime(merged.asiaEnd, DEFAULT_SETTINGS.asiaEnd);

  merged.scanIntervalMinutes = clampInt(merged.scanIntervalMinutes, DEFAULT_SETTINGS.scanIntervalMinutes, 5, 60);
  merged.scoreExpiryMinutes = clampInt(merged.scoreExpiryMinutes, DEFAULT_SETTINGS.scoreExpiryMinutes, 5, 90);
  merged.minBiasConfirm = clampInt(merged.minBiasConfirm, DEFAULT_SETTINGS.minBiasConfirm, 50, 90);
  merged.minPriorityConfirm = clampInt(merged.minPriorityConfirm, DEFAULT_SETTINGS.minPriorityConfirm, 50, 90);
  merged.neutralBand = clampInt(merged.neutralBand, DEFAULT_SETTINGS.neutralBand, 2, 20);
  merged.h1EmaFast = clampInt(merged.h1EmaFast, DEFAULT_SETTINGS.h1EmaFast, 5, 80);
  merged.h1EmaSlow = clampInt(merged.h1EmaSlow, DEFAULT_SETTINGS.h1EmaSlow, 10, 200);
  merged.m15EmaFast = clampInt(merged.m15EmaFast, DEFAULT_SETTINGS.m15EmaFast, 5, 80);
  merged.m15EmaSlow = clampInt(merged.m15EmaSlow, DEFAULT_SETTINGS.m15EmaSlow, 10, 200);
  merged.atrLength = clampInt(merged.atrLength, DEFAULT_SETTINGS.atrLength, 5, 50);
  merged.sweepLookbackCandles = clampInt(merged.sweepLookbackCandles, DEFAULT_SETTINGS.sweepLookbackCandles, 1, 12);
  merged.structureLookbackCandles = clampInt(merged.structureLookbackCandles, DEFAULT_SETTINGS.structureLookbackCandles, 8, 100);
  merged.expansionLookbackCandles = clampInt(merged.expansionLookbackCandles, DEFAULT_SETTINGS.expansionLookbackCandles, 3, 30);
  merged.maxTrapRiskCaution = clampInt(merged.maxTrapRiskCaution, DEFAULT_SETTINGS.maxTrapRiskCaution, 40, 90);
  merged.maxTrapRiskBlock = clampInt(merged.maxTrapRiskBlock, DEFAULT_SETTINGS.maxTrapRiskBlock, 50, 98);
  merged.minPressureAgreement = clampInt(merged.minPressureAgreement, DEFAULT_SETTINGS.minPressureAgreement, 45, 80);
  const drift = Number(merged.maxEntryDriftR);
  merged.maxEntryDriftR = Number.isFinite(drift) ? Math.max(0.2, Math.min(2, drift)) : DEFAULT_SETTINGS.maxEntryDriftR;

  if (merged.h1EmaFast >= merged.h1EmaSlow) merged.h1EmaSlow = merged.h1EmaFast + 20;
  if (merged.m15EmaFast >= merged.m15EmaSlow) merged.m15EmaSlow = merged.m15EmaFast + 20;
  if (merged.maxTrapRiskCaution >= merged.maxTrapRiskBlock) merged.maxTrapRiskBlock = Math.min(98, merged.maxTrapRiskCaution + 10);

  return merged;
}

module.exports = { DEFAULT_SETTINGS, mergeSettings };

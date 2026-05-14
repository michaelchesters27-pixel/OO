const { createSupabaseAdmin } = require('./supabase');
const { DEFAULT_SETTINGS, mergeSettings } = require('./default-settings');

const SCANNER_CODE = 'GOLD_REFEREE_V3';

function jsonHeaders() {
  return {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };
}

function response(statusCode, body) {
  return { statusCode, headers: jsonHeaders(), body: JSON.stringify(body) };
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function round(n, dp = 2) {
  if (!Number.isFinite(n)) return null;
  return Number(n.toFixed(dp));
}

function pct(n) {
  return clamp(Math.round(Number(n) || 0), 0, 100);
}

function hhmmToMinutes(value) {
  const [h, m] = String(value || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatDateInTz(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(date).reduce((acc, part) => {
    if (part.type !== 'literal') acc[part.type] = part.value;
    return acc;
  }, {});

  return {
    weekday: parts.weekday,
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    dateLabel: `${parts.year}-${parts.month}-${parts.day}`,
    timeLabel: `${parts.hour}:${parts.minute}:${parts.second}`,
    minuteOfDay: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function isWeekend(localParts) {
  return localParts.weekday === 'Sat' || localParts.weekday === 'Sun';
}

function inWindow(minuteOfDay, start, end) {
  const s = hhmmToMinutes(start);
  const e = hhmmToMinutes(end);
  if (s <= e) return minuteOfDay >= s && minuteOfDay <= e;
  return minuteOfDay >= s || minuteOfDay <= e;
}

function windowStatus(settings, localParts) {
  const m = localParts.minuteOfDay;
  const hits = [];
  if (settings.window1Enabled && inWindow(m, settings.window1Start, settings.window1End)) hits.push('WINDOW_1');
  if (settings.window2Enabled && inWindow(m, settings.window2Start, settings.window2End)) hits.push('WINDOW_2');
  if (settings.runOutsideWindows) hits.push('MANUAL_OVERRIDE');
  return hits;
}

function sessionNameForNow(settings, localParts) {
  const hits = windowStatus(settings, localParts);
  if (hits.includes('WINDOW_1')) return 'WINDOW_1';
  if (hits.includes('WINDOW_2')) return 'WINDOW_2';
  if (hits.includes('MANUAL_OVERRIDE')) return 'OUTSIDE_WINDOWS_OVERRIDE';
  return 'CLOSED';
}

function nextWindowLabel(settings, localParts) {
  if (!settings.refereeEnabled) return 'Referee is OFF';
  if (settings.runOutsideWindows) return `active now — next check in about ${settings.scanIntervalMinutes} minutes`;

  const now = localParts.minuteOfDay;
  const candidates = [];
  if (settings.window1Enabled) candidates.push([hhmmToMinutes(settings.window1Start), settings.window1Start]);
  if (settings.window2Enabled) candidates.push([hhmmToMinutes(settings.window2Start), settings.window2Start]);
  candidates.sort((a, b) => a[0] - b[0]);
  const nextToday = candidates.find(([min]) => now < min);
  if (nextToday) return `next active window today at ${nextToday[1]}`;
  return candidates.length ? `next active window next trading day at ${candidates[0][1]}` : 'no active windows enabled';
}

function scheduleState(settings, stateRow, mode = 'scheduled') {
  const now = new Date();
  const localParts = formatDateInTz(now, settings.timezone);
  const sessionName = sessionNameForNow(settings, localParts);
  const weekend = isWeekend(localParts);
  const isManual = mode === 'manual';
  const isEvent = mode === 'event';

  if (!settings.refereeEnabled) {
    return {
      shouldScan: false,
      canEvaluate: false,
      sessionName: 'OFF',
      status: 'OFF',
      localParts,
      nextScanLabel: 'Referee is switched OFF',
    };
  }

  if (weekend && !settings.weekendScanning && !isManual) {
    return {
      shouldScan: false,
      canEvaluate: false,
      sessionName: 'WEEKEND',
      status: 'WEEKEND_OFF',
      localParts,
      nextScanLabel: `weekend off — ${nextWindowLabel(settings, localParts)}`,
    };
  }

  const inActiveWindow = sessionName !== 'CLOSED';

  if (isManual) {
    return {
      shouldScan: true,
      canEvaluate: true,
      sessionName: inActiveWindow ? sessionName : 'MANUAL',
      status: 'FORCE_MANUAL',
      localParts,
      nextScanLabel: `manual scan requested at ${localParts.timeLabel}`,
    };
  }

  if (isEvent) {
    const allowed = inActiveWindow || settings.allowEventTriggersOutsideWindows;
    return {
      shouldScan: allowed,
      canEvaluate: allowed,
      sessionName: inActiveWindow ? sessionName : 'EVENT_OUTSIDE_WINDOWS',
      status: allowed ? 'EVENT_TRIGGERED' : 'EVENT_IGNORED_OUTSIDE_WINDOWS',
      localParts,
      nextScanLabel: allowed ? 'event evaluation running now' : nextWindowLabel(settings, localParts),
    };
  }

  if (!inActiveWindow) {
    return {
      shouldScan: false,
      canEvaluate: false,
      sessionName: 'CLOSED',
      status: 'OUTSIDE_WINDOWS',
      localParts,
      nextScanLabel: nextWindowLabel(settings, localParts),
    };
  }

  const lastScanTime = stateRow?.last_scan_time ? new Date(stateRow.last_scan_time) : null;
  const minutesSinceLast = lastScanTime ? (now.getTime() - lastScanTime.getTime()) / 60000 : Infinity;
  const due = minutesSinceLast >= Math.max(1, settings.scanIntervalMinutes - 0.25);

  return {
    shouldScan: due,
    canEvaluate: due,
    sessionName,
    status: due ? 'DUE' : 'WAITING_INTERVAL',
    localParts,
    nextScanLabel: due ? 'scan due now' : `waiting — next scan in about ${Math.max(1, Math.ceil(settings.scanIntervalMinutes - minutesSinceLast))} minutes`,
  };
}

async function getSettings(supabase) {
  const { data, error } = await supabase.from('referee_settings').select('settings, updated_at').eq('id', 1).maybeSingle();
  if (error) throw error;
  if (!data) {
    const settings = mergeSettings({ timezone: process.env.APP_TIMEZONE || DEFAULT_SETTINGS.timezone });
    const { error: insertError } = await supabase.from('referee_settings').upsert({ id: 1, settings, updated_at: new Date().toISOString() });
    if (insertError) throw insertError;
    return settings;
  }
  return mergeSettings(data.settings || {});
}

async function saveSettingsPatch(patch = {}) {
  const supabase = createSupabaseAdmin();
  const current = await getSettings(supabase);
  const settings = mergeSettings({ ...current, ...patch });
  const { data, error } = await supabase
    .from('referee_settings')
    .upsert({ id: 1, settings, updated_at: new Date().toISOString() })
    .select('settings, updated_at')
    .single();
  if (error) throw error;
  return mergeSettings(data.settings);
}

async function resetSettings() {
  const supabase = createSupabaseAdmin();
  const settings = mergeSettings({ timezone: process.env.APP_TIMEZONE || DEFAULT_SETTINGS.timezone });
  const { error } = await supabase.from('referee_settings').upsert({ id: 1, settings, updated_at: new Date().toISOString() });
  if (error) throw error;
  return settings;
}

async function getStatePayload() {
  const supabase = createSupabaseAdmin();
  const settings = await getSettings(supabase);
  const { data: state, error: stateError } = await supabase.from('referee_state').select('*').eq('id', 1).maybeSingle();
  if (stateError) throw stateError;
  const { data: runs, error: runsError } = await supabase.from('referee_runs').select('*').order('scan_time', { ascending: false }).limit(20);
  if (runsError) throw runsError;
  const { data: decisions, error: decisionsError } = await supabase.from('referee_decisions').select('*').order('created_at', { ascending: false }).limit(20);
  if (decisionsError) throw decisionsError;
  const sched = scheduleState(settings, state, 'scheduled');
  return { ok: true, settings, state, runs: runs || [], decisions: decisions || [], schedule: sched };
}

function parseNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeCandles(values) {
  if (!Array.isArray(values)) return [];
  return values.map(v => ({
    datetime: v.datetime,
    open: parseNumber(v.open),
    high: parseNumber(v.high),
    low: parseNumber(v.low),
    close: parseNumber(v.close),
    volume: parseNumber(v.volume) || 0,
  })).filter(c => c.datetime && [c.open, c.high, c.low, c.close].every(Number.isFinite))
    .sort((a, b) => String(a.datetime).localeCompare(String(b.datetime)));
}

async function fetchTimeSeries(symbol, interval, outputsize, timezone) {
  const apiKey = process.env.TWELVEDATA_API_KEY || process.env.TWELVE_DATA_API_KEY;
  if (!apiKey) throw new Error('Missing TWELVEDATA_API_KEY');

  const url = new URL('https://api.twelvedata.com/time_series');
  url.searchParams.set('symbol', symbol);
  url.searchParams.set('interval', interval);
  url.searchParams.set('outputsize', String(outputsize));
  url.searchParams.set('apikey', apiKey);
  url.searchParams.set('format', 'JSON');
  url.searchParams.set('timezone', timezone || 'Europe/London');

  const res = await fetch(url.toString());
  const json = await res.json();
  if (!res.ok || json.status === 'error' || json.code) {
    throw new Error(json.message || `Twelve Data error fetching ${symbol} ${interval}`);
  }
  return normalizeCandles(json.values || []);
}

function emaSeries(values, length) {
  const out = new Array(values.length).fill(null);
  if (values.length < length) return out;
  const k = 2 / (length + 1);
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (!Number.isFinite(value)) continue;
    if (i < length) sum += value;
    if (i === length - 1) out[i] = sum / length;
    if (i >= length) out[i] = value * k + out[i - 1] * (1 - k);
  }
  return out;
}

function trueRange(candles, index) {
  const c = candles[index];
  if (!c) return 0;
  if (index === 0) return c.high - c.low;
  const prev = candles[index - 1];
  return Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close));
}

function atr(candles, length = 14) {
  if (!candles.length) return null;
  const start = Math.max(0, candles.length - length);
  const trs = [];
  for (let i = start; i < candles.length; i += 1) trs.push(trueRange(candles, i));
  const valid = trs.filter(Number.isFinite);
  if (!valid.length) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function highest(candles, prop = 'high') {
  return candles.reduce((max, c) => Math.max(max, c[prop]), -Infinity);
}

function lowest(candles, prop = 'low') {
  return candles.reduce((min, c) => Math.min(min, c[prop]), Infinity);
}

function bodyPct(c) {
  const range = c.high - c.low;
  if (range <= 0) return 0;
  return Math.abs(c.close - c.open) / range;
}

function upperWickPct(c) {
  const range = c.high - c.low;
  if (range <= 0) return 0;
  return (c.high - Math.max(c.open, c.close)) / range;
}

function lowerWickPct(c) {
  const range = c.high - c.low;
  if (range <= 0) return 0;
  return (Math.min(c.open, c.close) - c.low) / range;
}

function vwapProxy(candles, length = 48) {
  const slice = candles.slice(-length);
  if (!slice.length) return null;
  const hasVolume = slice.some(c => c.volume > 0);
  if (hasVolume) {
    const totals = slice.reduce((acc, c) => {
      const typical = (c.high + c.low + c.close) / 3;
      acc.pv += typical * c.volume;
      acc.v += c.volume;
      return acc;
    }, { pv: 0, v: 0 });
    if (totals.v > 0) return totals.pv / totals.v;
  }
  return slice.reduce((sum, c) => sum + ((c.high + c.low + c.close) / 3), 0) / slice.length;
}

function calculateBias(h1, m15, settings) {
  const reasons = [];
  const h1Close = h1.map(c => c.close);
  const m15Close = m15.map(c => c.close);
  const h1Fast = emaSeries(h1Close, settings.h1EmaFast);
  const h1Slow = emaSeries(h1Close, settings.h1EmaSlow);
  const m15Fast = emaSeries(m15Close, settings.m15EmaFast);
  const m15Slow = emaSeries(m15Close, settings.m15EmaSlow);
  const h1Atr = atr(h1, settings.atrLength) || 1;
  const m15Atr = atr(m15, settings.atrLength) || 1;

  const lastH1 = h1[h1.length - 1];
  const lastM15 = m15[m15.length - 1];
  const h1FastNow = h1Fast[h1Fast.length - 1];
  const h1SlowNow = h1Slow[h1Slow.length - 1];
  const m15FastNow = m15Fast[m15Fast.length - 1];
  const m15SlowNow = m15Slow[m15Slow.length - 1];
  const h1SlowBack = h1Slow[Math.max(0, h1Slow.length - 6)];

  let bull = 0;
  let bear = 0;

  if (lastH1 && h1SlowNow) {
    if (lastH1.close > h1SlowNow + h1Atr * 0.03) { bull += 24; reasons.push('H1 price is above EMA50'); }
    else if (lastH1.close < h1SlowNow - h1Atr * 0.03) { bear += 24; reasons.push('H1 price is below EMA50'); }
  }

  if (h1FastNow && h1SlowNow) {
    if (h1FastNow > h1SlowNow) { bull += 18; reasons.push('H1 EMA20 is above EMA50'); }
    else if (h1FastNow < h1SlowNow) { bear += 18; reasons.push('H1 EMA20 is below EMA50'); }
  }

  if (h1SlowNow && h1SlowBack) {
    const slope = (h1SlowNow - h1SlowBack) / h1Atr;
    if (slope > 0.04) { bull += 13; reasons.push('H1 EMA50 is sloping upward'); }
    else if (slope < -0.04) { bear += 13; reasons.push('H1 EMA50 is sloping downward'); }
  }

  if (lastM15 && m15FastNow && m15SlowNow) {
    if (lastM15.close > m15FastNow && m15FastNow > m15SlowNow) { bull += 20; reasons.push('M15 price is holding bullish EMA structure'); }
    else if (lastM15.close < m15FastNow && m15FastNow < m15SlowNow) { bear += 20; reasons.push('M15 price is holding bearish EMA structure'); }
  }

  const lookback = settings.structureLookbackCandles;
  const structureSlice = m15.slice(Math.max(0, m15.length - lookback - 2), -2);
  if (lastM15 && structureSlice.length >= 8) {
    const recentHigh = highest(structureSlice, 'high');
    const recentLow = lowest(structureSlice, 'low');
    if (lastM15.close > recentHigh + m15Atr * 0.05) { bull += 15; reasons.push('M15 has broken recent structure upward'); }
    else if (lastM15.close < recentLow - m15Atr * 0.05) { bear += 15; reasons.push('M15 has broken recent structure downward'); }
  }

  const recentM15 = m15.slice(-4);
  if (recentM15.length >= 3) {
    const net = recentM15[recentM15.length - 1].close - recentM15[0].open;
    if (net > m15Atr * 0.35) { bull += 10; reasons.push('Recent M15 momentum is bullish'); }
    else if (net < -m15Atr * 0.35) { bear += 10; reasons.push('Recent M15 momentum is bearish'); }
  }

  const total = Math.max(1, bull + bear);
  const bullishScore = Math.round((bull / total) * 100);
  const bearishScore = Math.round((bear / total) * 100);
  const diff = Math.abs(bullishScore - bearishScore);
  let label = 'NEUTRAL';
  if (bullishScore >= settings.minBiasConfirm && diff >= settings.neutralBand) label = 'BULLISH';
  if (bearishScore >= settings.minBiasConfirm && diff >= settings.neutralBand) label = 'BEARISH';

  return {
    label,
    bullishScore,
    bearishScore,
    reasons,
    values: {
      h1Close: round(lastH1?.close),
      m15Close: round(lastM15?.close),
      h1EmaFast: round(h1FastNow),
      h1EmaSlow: round(h1SlowNow),
      m15EmaFast: round(m15FastNow),
      m15EmaSlow: round(m15SlowNow),
      h1Atr: round(h1Atr),
      m15Atr: round(m15Atr),
    },
  };
}

function candleDate(datetime) { return String(datetime || '').slice(0, 10); }
function candleTimeMinutes(datetime) {
  const time = String(datetime || '').slice(11, 16);
  if (!time.includes(':')) return null;
  return hhmmToMinutes(time);
}

function levelsFromCandles(m5, daily, settings, currentDate) {
  const asiaStart = hhmmToMinutes(settings.asiaStart);
  const asiaEnd = hhmmToMinutes(settings.asiaEnd);
  const asiaCandles = m5.filter(c => candleDate(c.datetime) === currentDate)
    .filter(c => {
      const t = candleTimeMinutes(c.datetime);
      return t !== null && t >= asiaStart && t <= asiaEnd;
    });
  const prevDay = daily.length >= 2 ? daily[daily.length - 2] : null;
  const today = daily.length >= 1 ? daily[daily.length - 1] : null;
  return {
    asiaHigh: asiaCandles.length ? highest(asiaCandles, 'high') : null,
    asiaLow: asiaCandles.length ? lowest(asiaCandles, 'low') : null,
    prevDayHigh: prevDay?.high || null,
    prevDayLow: prevDay?.low || null,
    todayHigh: today?.high || null,
    todayLow: today?.low || null,
  };
}

function distanceToLevels(price, levels) {
  const list = [
    ['Asia high', levels.asiaHigh],
    ['Asia low', levels.asiaLow],
    ['Previous day high', levels.prevDayHigh],
    ['Previous day low', levels.prevDayLow],
    ['Today high', levels.todayHigh],
    ['Today low', levels.todayLow],
  ].filter(([, value]) => Number.isFinite(value));
  if (!list.length || !Number.isFinite(price)) return { nearestName: null, nearestDistance: Infinity, nearestValue: null };
  return list.reduce((best, [name, value]) => {
    const distance = Math.abs(price - value);
    if (distance < best.nearestDistance) return { nearestName: name, nearestValue: value, nearestDistance: distance };
    return best;
  }, { nearestName: null, nearestDistance: Infinity, nearestValue: null });
}

function detectRecentSweeps(m5, levels, atrValue, lookback) {
  const recent = m5.slice(-lookback);
  const levelList = [
    ['Asia high', levels.asiaHigh, 'HIGH'],
    ['Previous day high', levels.prevDayHigh, 'HIGH'],
    ['Today high', levels.todayHigh, 'HIGH'],
    ['Asia low', levels.asiaLow, 'LOW'],
    ['Previous day low', levels.prevDayLow, 'LOW'],
    ['Today low', levels.todayLow, 'LOW'],
  ].filter(([, value]) => Number.isFinite(value));
  const sweeps = [];
  const buffer = (atrValue || 1) * 0.03;
  for (const candle of recent) {
    for (const [name, value, side] of levelList) {
      if (side === 'HIGH' && candle.high > value + buffer && candle.close < value) sweeps.push({ level: name, type: 'HIGH_SWEEP_RECLAIM', directionFavoured: 'SELL', datetime: candle.datetime });
      if (side === 'LOW' && candle.low < value - buffer && candle.close > value) sweeps.push({ level: name, type: 'LOW_SWEEP_RECLAIM', directionFavoured: 'BUY', datetime: candle.datetime });
    }
  }
  return sweeps;
}

function marketEfficiency(candles) {
  if (candles.length < 3) return 0.5;
  const net = Math.abs(candles[candles.length - 1].close - candles[0].open);
  let path = 0;
  for (let i = 1; i < candles.length; i += 1) path += Math.abs(candles[i].close - candles[i - 1].close);
  if (path <= 0) return 0.5;
  return clamp(net / path, 0, 1);
}

function calculatePriority(m5, m15, daily, bias, settings, localDate) {
  const reasons = [];
  const liquidityReasons = [];
  const expansionReasons = [];
  const latest = m5[m5.length - 1];
  const latestM15 = m15[m15.length - 1];
  const m5Atr = atr(m5, settings.atrLength) || 1;
  const m15Atr = atr(m15, settings.atrLength) || 1;
  const levels = levelsFromCandles(m5, daily, settings, localDate);
  const nearest = distanceToLevels(latest?.close, levels);
  const sweeps = detectRecentSweeps(m5, levels, m5Atr, settings.sweepLookbackCandles);
  const m15Close = m15.map(c => c.close);
  const m15Fast = emaSeries(m15Close, settings.m15EmaFast);
  const m15FastNow = m15Fast[m15Fast.length - 1];
  const vwap = vwapProxy(m5, 72);
  const efficiency = marketEfficiency(m5.slice(-24));

  let liquidity = 0;
  let expansion = 0;

  if (sweeps.length) { liquidity += 32; liquidityReasons.push(`Recent ${sweeps[0].level} sweep and reclaim detected`); }
  if (nearest.nearestDistance < m15Atr * 0.25) { liquidity += 18; liquidityReasons.push(`Price is very close to ${nearest.nearestName}`); }
  else if (nearest.nearestDistance < m15Atr * 0.55) { liquidity += 10; liquidityReasons.push(`Price is near ${nearest.nearestName}`); }

  const recentM5 = m5.slice(-6);
  const rejection = recentM5.some(c => upperWickPct(c) > 0.48 || lowerWickPct(c) > 0.48);
  if (rejection) { liquidity += 18; liquidityReasons.push('Recent M5 candle shows rejection wick behaviour'); }

  if (efficiency < 0.34) { liquidity += 16; liquidityReasons.push('Market has been choppy/ranging, which suits sweep setups'); }
  else if (efficiency > 0.55) { expansion += 15; expansionReasons.push('Market is moving directionally, which suits continuation setups'); }

  const recentExpansion = m15.slice(-settings.expansionLookbackCandles).filter(c => (c.high - c.low) > m15Atr * 1.05 && bodyPct(c) > 0.55);
  if (recentExpansion.length) { expansion += 26; expansionReasons.push('Recent M15 expansion candle detected'); }

  const structureSlice = m15.slice(Math.max(0, m15.length - settings.structureLookbackCandles - 2), -2);
  if (latestM15 && structureSlice.length >= 8) {
    const swingHigh = highest(structureSlice, 'high');
    const swingLow = lowest(structureSlice, 'low');
    if (latestM15.close > swingHigh + m15Atr * 0.05 || latestM15.close < swingLow - m15Atr * 0.05) {
      expansion += 18;
      expansionReasons.push('M15 has made a clean structure break');
    }
  }

  if (bias.label === 'BULLISH' || bias.label === 'BEARISH') { expansion += 20; expansionReasons.push(`${bias.label} directional bias supports continuation conditions`); }

  if (latest && Number.isFinite(m15FastNow)) {
    const nearEma = Math.abs(latest.close - m15FastNow) <= m15Atr * 0.45;
    const nearVwap = Number.isFinite(vwap) && Math.abs(latest.close - vwap) <= m15Atr * 0.45;
    if (nearEma || nearVwap) { expansion += 14; expansionReasons.push('Price is near EMA/VWAP pullback area'); }
  }

  const last3 = m5.slice(-3);
  if (last3.length === 3) {
    const net = last3[2].close - last3[0].open;
    if ((bias.label === 'BULLISH' && net > m5Atr * 0.25) || (bias.label === 'BEARISH' && net < -m5Atr * 0.25)) {
      expansion += 9;
      expansionReasons.push('Recent M5 movement is following the bias');
    }
  }

  liquidity = clamp(Math.round(liquidity), 0, 100);
  expansion = clamp(Math.round(expansion), 0, 100);

  let label = 'NEUTRAL';
  if (liquidity >= settings.minPriorityConfirm && liquidity - expansion >= settings.neutralBand) label = 'LIQUIDITY_SWEEP';
  if (expansion >= settings.minPriorityConfirm && expansion - liquidity >= settings.neutralBand) label = 'EXPANSION_CONTINUATION';
  if (liquidity >= settings.minPriorityConfirm && expansion >= settings.minPriorityConfirm && Math.abs(liquidity - expansion) < settings.neutralBand) label = 'BALANCED_HIGH_CONFLUENCE';

  reasons.push(...liquidityReasons.map(r => `Liquidity: ${r}`));
  reasons.push(...expansionReasons.map(r => `Expansion: ${r}`));

  return {
    label,
    liquidityScore: liquidity,
    expansionScore: expansion,
    reasons,
    liquidityReasons,
    expansionReasons,
    levels: Object.fromEntries(Object.entries(levels).map(([k, v]) => [k, round(v)])),
    nearestLevel: { name: nearest.nearestName, value: round(nearest.nearestValue), distance: round(nearest.nearestDistance) },
    sweeps,
    values: { latestPrice: round(latest?.close), m5Atr: round(m5Atr), m15Atr: round(m15Atr), m15Ema20: round(m15FastNow), vwapProxy: round(vwap), efficiency: round(efficiency, 3) },
  };
}

function finalMarketDecision(bias, priority) {
  if (bias.label === 'NEUTRAL' && priority.label === 'NEUTRAL') return { decision: 'NO CLEAR PRIORITY', summary: 'Bias and scanner priority are neutral. Wait for cleaner conditions.' };
  if (bias.label === 'NEUTRAL') return { decision: 'WAIT — BIAS NEUTRAL', summary: `Priority leans ${priority.label.replace(/_/g, ' ')}, but directional bias is neutral.` };
  if (priority.label === 'NEUTRAL') return { decision: `WAIT — ${bias.label} BIAS BUT NO SCANNER PRIORITY`, summary: `Bias is ${bias.label}, but market does not clearly favour Liquidity Sweep or Expansion Continuation.` };
  if (priority.label === 'BALANCED_HIGH_CONFLUENCE') return { decision: `${bias.label} BIAS — BOTH SCANNERS SUITABLE`, summary: `Bias is ${bias.label}. Both scanner styles have strong readings.` };
  return { decision: `${bias.label} BIAS — FAVOUR ${priority.label.replace(/_/g, ' ')}`, summary: `Bias is ${bias.label}. Current market conditions favour ${priority.label.replace(/_/g, ' ')}.` };
}

async function computeReferee(settings, triggerType, sessionName, localParts) {
  const [h1, m15, m5, daily] = await Promise.all([
    fetchTimeSeries(settings.symbol, '1h', 220, settings.timezone),
    fetchTimeSeries(settings.symbol, '15min', 240, settings.timezone),
    fetchTimeSeries(settings.symbol, '5min', 520, settings.timezone),
    fetchTimeSeries(settings.symbol, '1day', 12, settings.timezone),
  ]);

  if (h1.length < 80 || m15.length < 80 || m5.length < 80 || daily.length < 2) throw new Error('Not enough Twelve Data candles returned for referee calculation');

  const bias = calculateBias(h1, m15, settings);
  const priority = calculatePriority(m5, m15, daily, bias, settings, localParts.dateLabel);
  const decision = finalMarketDecision(bias, priority);
  const marketSnapshot = {
    localDate: localParts.dateLabel,
    localTime: localParts.timeLabel,
    sessionName,
    symbol: settings.symbol,
    price: priority.values.latestPrice,
    biasValues: bias.values,
    priorityValues: priority.values,
    levels: priority.levels,
    nearestLevel: priority.nearestLevel,
    sweeps: priority.sweeps,
  };

  return {
    scanner_code: SCANNER_CODE,
    symbol: settings.symbol,
    trigger_type: triggerType,
    status: 'SCANNED',
    session_name: sessionName,
    bias_label: bias.label,
    bullish_score: bias.bullishScore,
    bearish_score: bias.bearishScore,
    priority_label: priority.label,
    liquidity_score: priority.liquidityScore,
    expansion_score: priority.expansionScore,
    final_decision: decision.decision,
    summary: decision.summary,
    reasons: { bias: bias.reasons, priority: priority.reasons, liquidity: priority.liquidityReasons, expansion: priority.expansionReasons },
    market_snapshot: marketSnapshot,
    raw_payload: { settingsUsed: settings, candleCounts: { h1: h1.length, m15: m15.length, m5: m5.length, daily: daily.length } },
    scan_time: new Date().toISOString(),
  };
}

function normalizeIdeaPackage(payload = {}) {
  const idea = payload.trade_idea || payload.idea || payload;
  const pressure = payload.pressure_read || payload.pressure || payload.pressureRead || payload;
  const source = String(idea.source || payload.source || '').toLowerCase();
  const directionRaw = String(idea.direction || payload.direction || '').toUpperCase();
  const direction = directionRaw.includes('BUY') ? 'BUY' : directionRaw.includes('SELL') ? 'SELL' : null;
  return {
    source: source.includes('expansion') ? 'expansion' : source.includes('liquidity') ? 'liquidity' : source || null,
    scanner_label: source.includes('expansion') ? 'Expansion Continuation' : source.includes('liquidity') ? 'Liquidity Sweep' : (idea.scanner || payload.scanner || 'Unknown'),
    direction,
    setup_type: idea.setup_type || idea.setupType || payload.setup_type || null,
    idea_id: idea.idea_id || idea.id || payload.idea_id || payload.id || null,
    entry: parseNumber(idea.entry || payload.entry),
    stop: parseNumber(idea.stop || idea.stop_loss || payload.stop || payload.stop_loss),
    tp1: parseNumber(idea.tp1 || payload.tp1),
    tp2: parseNumber(idea.tp2 || payload.tp2),
    original: payload,
    pressure: {
      pressure_score: pct(pressure.pressure_score ?? pressure.pressure ?? pressure.pressureScore),
      bullish_pressure: pct(pressure.bullish_pressure ?? pressure.bullishPressure),
      bearish_pressure: pct(pressure.bearish_pressure ?? pressure.bearishPressure),
      compression_score: pct(pressure.compression_score ?? pressure.compression ?? pressure.compressionScore),
      expansion_threat: pct(pressure.expansion_threat ?? pressure.expansionThreat),
      trap_risk: pct(pressure.trap_risk ?? pressure.trapRisk),
      intent_score: pct(pressure.intent_score ?? pressure.intent ?? pressure.intentScore),
      market_state: pressure.market_state || pressure.marketState || null,
      raw: pressure,
    },
  };
}

function pressureSupportsDirection(direction, pressure) {
  if (direction === 'BUY') return pressure.bullish_pressure >= pressure.bearish_pressure + 8 && pressure.bullish_pressure >= 45;
  if (direction === 'SELL') return pressure.bearish_pressure >= pressure.bullish_pressure + 8 && pressure.bearish_pressure >= 45;
  return false;
}


function commandCentreUrl() {
  const siteBase = String(process.env.COMMAND_SUITE_BASE_URL || process.env.URL || process.env.DEPLOY_URL || '').replace(/\/$/, '');
  const url = String(process.env.COMMAND_CENTRE_URL || (siteBase ? `${siteBase}/.netlify/functions/command-referee-decision` : '')).trim();
  return url || null;
}

function firstFinite(...values) {
  for (const value of values) {
    const n = parseNumber(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function buildCommandCentrePayload(savedDecision, verdict, refereeResult, normalized) {
  const symbol = normalized.original?.symbol || normalized.original?.trade_idea?.symbol || normalized.original?.idea?.symbol || normalized.original?.trigger?.symbol || refereeResult.symbol || normalized.symbol || process.env.DEFAULT_SYMBOL || 'XAU/USD';
  const takeProfit = firstFinite(
    normalized.tp1,
    normalized.original?.take_profit,
    normalized.original?.tp,
    normalized.original?.target,
    normalized.original?.trade_idea?.take_profit,
    normalized.original?.trade_idea?.tp,
    normalized.original?.trade_idea?.tp1,
    normalized.original?.trade_idea?.target,
    normalized.original?.idea?.take_profit,
    normalized.original?.idea?.tp,
    normalized.original?.idea?.tp1,
    normalized.original?.idea?.target,
    normalized.original?.trigger?.take_profit,
    normalized.original?.trigger?.tp,
    normalized.original?.trigger?.tp1,
    normalized.original?.trigger?.target
  );

  const tradeIdea = {
    source: normalized.source,
    scanner: normalized.scanner_label,
    symbol,
    direction: normalized.direction,
    order_type: normalized.direction === 'BUY' ? 'BUY STOP' : normalized.direction === 'SELL' ? 'SELL STOP' : null,
    setup_type: normalized.setup_type,
    idea_id: normalized.idea_id,
    entry: normalized.entry,
    stop_loss: normalized.stop,
    stop: normalized.stop,
    take_profit: takeProfit,
    tp: takeProfit,
    tp1: takeProfit,
  };

  return {
    final_decision: 'APPROVED',
    decision: 'APPROVED',
    referee_decision_id: savedDecision?.id || null,
    symbol,
    source: normalized.source,
    direction: normalized.direction,
    order_type: tradeIdea.order_type,
    entry: tradeIdea.entry,
    stop_loss: tradeIdea.stop_loss,
    take_profit: tradeIdea.take_profit,
    trade_idea: tradeIdea,
    pressure_read: normalized.pressure,
    referee: {
      id: savedDecision?.id || null,
      decision: 'APPROVED',
      final_decision: 'APPROVED',
      summary: verdict.summary,
      reason: verdict.summary,
      symbol,
      source: normalized.source,
      scanner: normalized.scanner_label,
      direction: normalized.direction,
      idea_id: normalized.idea_id,
      entry: tradeIdea.entry,
      stop_loss: tradeIdea.stop_loss,
      stop: tradeIdea.stop_loss,
      take_profit: tradeIdea.take_profit,
      tp: tradeIdea.take_profit,
      trade_idea: tradeIdea,
      bias_label: refereeResult.bias_label,
      bullish_score: refereeResult.bullish_score,
      bearish_score: refereeResult.bearish_score,
      priority_label: refereeResult.priority_label,
      liquidity_score: refereeResult.liquidity_score,
      expansion_score: refereeResult.expansion_score,
    },
    referee_snapshot: {
      bias_label: refereeResult.bias_label,
      bullish_score: refereeResult.bullish_score,
      bearish_score: refereeResult.bearish_score,
      priority_label: refereeResult.priority_label,
      liquidity_score: refereeResult.liquidity_score,
      expansion_score: refereeResult.expansion_score,
      market_snapshot: refereeResult.market_snapshot,
      current_price: verdict.current_price,
      risk_distance: verdict.risk_distance,
    },
  };
}

async function sendApprovedIdeaToCommandCentre(savedDecision, verdict, refereeResult, normalized) {
  if (verdict.decision !== 'APPROVED') {
    return { attempted: false, sent: false, reason: `Referee decision was ${verdict.decision}. Only exact APPROVED ideas are sent to Command Centre.` };
  }

  const url = commandCentreUrl();
  if (!url) return { attempted: false, sent: false, reason: 'COMMAND_CENTRE_URL is not configured in Referee Netlify variables.' };

  const payload = buildCommandCentrePayload(savedDecision, verdict, refereeResult, normalized);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    let json = null;
    try { json = await res.json(); } catch (_) { json = null; }
    return {
      attempted: true,
      sent: res.ok,
      status: res.status,
      url,
      command_response: json,
      payload,
    };
  } catch (error) {
    return {
      attempted: true,
      sent: false,
      url,
      error: error.message || 'Failed to send approved idea to Command Centre',
      payload,
    };
  }
}

function evaluateIdea(settings, refereeResult, normalized) {
  const reasons = [];
  const warnings = [];
  const blocks = [];
  const { direction, source, entry, stop, pressure } = normalized;
  const price = parseNumber(refereeResult.market_snapshot?.price);
  const risk = Number.isFinite(entry) && Number.isFinite(stop) ? Math.abs(entry - stop) : null;

  if (!direction) blocks.push('Trade direction was not supplied clearly.');

  const wantedBias = direction === 'BUY' ? 'BULLISH' : direction === 'SELL' ? 'BEARISH' : null;
  const alignedBiasScore = direction === 'BUY' ? refereeResult.bullish_score : refereeResult.bearish_score;
  if (wantedBias && refereeResult.bias_label === wantedBias && alignedBiasScore >= settings.minBiasConfirm) reasons.push(`Referee bias supports ${direction}: ${wantedBias} ${alignedBiasScore}%.`);
  else if (wantedBias && refereeResult.bias_label === 'NEUTRAL') warnings.push(`Bias is neutral, not strongly ${wantedBias}.`);
  else if (wantedBias) blocks.push(`Bias disagrees with idea. Idea is ${direction}, referee bias is ${refereeResult.bias_label}.`);

  const wantedPriority = source === 'liquidity' ? 'LIQUIDITY_SWEEP' : source === 'expansion' ? 'EXPANSION_CONTINUATION' : null;
  const sourceScore = source === 'liquidity' ? refereeResult.liquidity_score : source === 'expansion' ? refereeResult.expansion_score : 0;
  if (wantedPriority && (refereeResult.priority_label === wantedPriority || refereeResult.priority_label === 'BALANCED_HIGH_CONFLUENCE') && sourceScore >= settings.minPriorityConfirm) reasons.push(`Scanner priority supports ${normalized.scanner_label}: ${sourceScore}%.`);
  else if (wantedPriority && refereeResult.priority_label === 'NEUTRAL') warnings.push(`Scanner priority is neutral; ${normalized.scanner_label} is not clearly favoured.`);
  else if (wantedPriority) warnings.push(`Current priority is ${String(refereeResult.priority_label || 'NEUTRAL').replace(/_/g, ' ')}, not ${normalized.scanner_label}.`);

  const pressureAligned = pressureSupportsDirection(direction, pressure);
  if (pressureAligned) reasons.push(`Pressure read supports ${direction}. Bullish ${pressure.bullish_pressure}% / bearish ${pressure.bearish_pressure}%.`);
  else warnings.push(`Pressure does not clearly support ${direction}. Bullish ${pressure.bullish_pressure}% / bearish ${pressure.bearish_pressure}%.`);

  if (pressure.trap_risk >= settings.maxTrapRiskBlock) blocks.push(`Trap risk is too high at ${pressure.trap_risk}%.`);
  else if (pressure.trap_risk >= settings.maxTrapRiskCaution) warnings.push(`Trap risk is elevated at ${pressure.trap_risk}%.`);
  else reasons.push(`Trap risk acceptable at ${pressure.trap_risk}%.`);

  if (Number.isFinite(entry) && Number.isFinite(stop) && Number.isFinite(price) && Number.isFinite(risk) && risk > 0) {
    const driftR = direction === 'BUY' ? (price - entry) / risk : direction === 'SELL' ? (entry - price) / risk : 0;
    const invalidated = direction === 'BUY' ? price <= stop : direction === 'SELL' ? price >= stop : false;
    if (invalidated) blocks.push('Current price has already crossed or touched the stop area.');
    else if (driftR > settings.maxEntryDriftR) blocks.push(`Price has moved too far from entry: ${round(driftR, 2)}R away.`);
    else if (driftR > settings.maxEntryDriftR * 0.55) warnings.push(`Price has already moved ${round(driftR, 2)}R from entry.`);
    else reasons.push(`Entry is still within acceptable range: ${round(driftR, 2)}R from entry.`);
  } else {
    warnings.push('Entry/stop details were missing, so price-distance validation was limited.');
  }

  if (pressure.expansion_threat >= 65) reasons.push(`Expansion threat is active at ${pressure.expansion_threat}%.`);
  if (pressure.compression_score >= 70) warnings.push(`Compression is high at ${pressure.compression_score}%; breakout/fakeout risk may be elevated.`);

  let decision = 'APPROVED';
  if (blocks.length) decision = 'BLOCKED';
  else if (warnings.length >= 2) decision = 'CAUTION';
  else if (warnings.length === 1) decision = 'APPROVED_WITH_CAUTION';

  const summary = decision === 'APPROVED'
    ? `${normalized.scanner_label} ${direction} is approved by Referee.`
    : decision === 'APPROVED_WITH_CAUTION'
      ? `${normalized.scanner_label} ${direction} is approved, but with one caution.`
      : decision === 'CAUTION'
        ? `${normalized.scanner_label} ${direction} is not blocked, but conditions need caution.`
        : `${normalized.scanner_label} ${direction} is blocked by Referee.`;

  return { decision, summary, reasons, warnings, blocks, current_price: price, risk_distance: round(risk) };
}

async function upsertStateFromResult(supabase, result, latestEventDecision = null) {
  const nowIso = result.scan_time;
  const statePayload = {
    id: 1,
    scanner_code: SCANNER_CODE,
    symbol: result.symbol,
    status: result.status,
    session_name: result.session_name,
    bias_label: result.bias_label,
    bullish_score: result.bullish_score,
    bearish_score: result.bearish_score,
    priority_label: result.priority_label,
    liquidity_score: result.liquidity_score,
    expansion_score: result.expansion_score,
    final_decision: result.final_decision,
    summary: result.summary,
    reasons: result.reasons,
    market_snapshot: result.market_snapshot,
    latest_event_decision: latestEventDecision,
    raw_payload: result.raw_payload,
    last_scan_time: nowIso,
    next_scan_time: null,
    updated_at: nowIso,
  };
  const { error } = await supabase.from('referee_state').upsert(statePayload);
  if (error) throw error;
  return statePayload;
}

async function upsertPausedState(supabase, settings, sched, message, previousState = null) {
  const nowIso = new Date().toISOString();
  const payload = {
    id: 1,
    scanner_code: SCANNER_CODE,
    symbol: settings.symbol,
    status: sched.status === 'OFF' ? 'OFF' : 'PAUSED',
    session_name: sched.sessionName,
    bias_label: previousState?.bias_label || null,
    bullish_score: previousState?.bullish_score || null,
    bearish_score: previousState?.bearish_score || null,
    priority_label: previousState?.priority_label || null,
    liquidity_score: previousState?.liquidity_score || null,
    expansion_score: previousState?.expansion_score || null,
    final_decision: sched.status,
    summary: message,
    reasons: previousState?.reasons || null,
    market_snapshot: previousState?.market_snapshot || null,
    latest_event_decision: previousState?.latest_event_decision || null,
    last_scan_time: previousState?.last_scan_time || null,
    next_scan_time: null,
    raw_payload: { schedule: sched, settings, previousStatus: previousState?.status || null },
    updated_at: nowIso,
  };
  const { error } = await supabase.from('referee_state').upsert(payload);
  if (error) throw error;
}

async function runRefereeScan({ trigger = 'MANUAL', mode = 'manual' } = {}) {
  const supabase = createSupabaseAdmin();
  const settings = await getSettings(supabase);
  const { data: stateRow, error: stateError } = await supabase.from('referee_state').select('*').eq('id', 1).maybeSingle();
  if (stateError) throw stateError;

  const sched = scheduleState(settings, stateRow, mode);
  if (!sched.shouldScan) {
    const message = `Referee paused: ${sched.status}. ${sched.nextScanLabel}.`;
    if (sched.status !== 'WAITING_INTERVAL') await upsertPausedState(supabase, settings, sched, message, stateRow);
    return { ok: true, scanned: false, ignored: sched.status === 'OFF' || sched.status.includes('IGNORED'), settings, schedule: sched, message };
  }

  const result = await computeReferee(settings, trigger, sched.sessionName, sched.localParts);
  const { error: insertError } = await supabase.from('referee_runs').insert(result);
  if (insertError) throw insertError;
  const statePayload = await upsertStateFromResult(supabase, result, stateRow?.latest_event_decision || null);
  return { ok: true, scanned: true, settings, schedule: sched, state: statePayload, result };
}

async function evaluateTradeIdea(eventPayload = {}) {
  const supabase = createSupabaseAdmin();
  const settings = await getSettings(supabase);
  const { data: stateRow, error: stateError } = await supabase.from('referee_state').select('*').eq('id', 1).maybeSingle();
  if (stateError) throw stateError;
  const sched = scheduleState(settings, stateRow, 'event');
  const normalized = normalizeIdeaPackage(eventPayload);

  if (!sched.shouldScan) {
    const decisionRow = {
      scanner_code: SCANNER_CODE,
      symbol: settings.symbol,
      source_scanner: normalized.source,
      source_idea_id: normalized.idea_id,
      direction: normalized.direction,
      decision: 'IGNORED',
      verdict: sched.status,
      summary: sched.status === 'OFF' ? 'Referee is OFF. Event ignored.' : 'Referee is outside active windows. Event ignored.',
      reasons: { blocks: [sched.nextScanLabel], warnings: [], reasons: [] },
      trade_idea: normalized.original,
      pressure_read: normalized.pressure,
      referee_snapshot: null,
      raw_payload: { schedule: sched, settings },
    };
    const { data, error } = await supabase.from('referee_decisions').insert(decisionRow).select('*').single();
    if (error) throw error;
    return { ok: false, ignored: true, decision: 'IGNORED', status: sched.status, message: decisionRow.summary, settings, schedule: sched, saved: data };
  }

  const refereeResult = await computeReferee(settings, 'EVENT_PRESSURE', sched.sessionName, sched.localParts);
  const verdict = evaluateIdea(settings, refereeResult, normalized);
  const nowIso = new Date().toISOString();
  refereeResult.raw_payload = { ...refereeResult.raw_payload, eventPayload: normalized.original, eventVerdict: verdict };
  refereeResult.final_decision = `EVENT ${verdict.decision}`;
  refereeResult.summary = verdict.summary;
  refereeResult.scan_time = nowIso;

  const { error: runError } = await supabase.from('referee_runs').insert(refereeResult);
  if (runError) throw runError;

  const decisionRow = {
    scanner_code: SCANNER_CODE,
    symbol: settings.symbol,
    source_scanner: normalized.source,
    source_idea_id: normalized.idea_id,
    direction: normalized.direction,
    decision: verdict.decision,
    verdict: verdict.decision,
    summary: verdict.summary,
    reasons: { reasons: verdict.reasons, warnings: verdict.warnings, blocks: verdict.blocks },
    trade_idea: normalized.original,
    pressure_read: normalized.pressure,
    referee_snapshot: {
      bias_label: refereeResult.bias_label,
      bullish_score: refereeResult.bullish_score,
      bearish_score: refereeResult.bearish_score,
      priority_label: refereeResult.priority_label,
      liquidity_score: refereeResult.liquidity_score,
      expansion_score: refereeResult.expansion_score,
      market_snapshot: refereeResult.market_snapshot,
      current_price: verdict.current_price,
      risk_distance: verdict.risk_distance,
    },
    raw_payload: { normalized, settingsUsed: settings, schedule: sched },
  };

  const { data: savedDecision, error: decisionError } = await supabase.from('referee_decisions').insert(decisionRow).select('*').single();
  if (decisionError) throw decisionError;

  const commandCentreHandoff = await sendApprovedIdeaToCommandCentre(savedDecision, verdict, refereeResult, normalized);
  let finalSavedDecision = savedDecision;
  if (savedDecision?.id) {
    const updatedRawPayload = { ...(savedDecision.raw_payload || {}), command_centre_handoff: commandCentreHandoff };
    const { data: updatedDecision, error: updateDecisionError } = await supabase
      .from('referee_decisions')
      .update({ raw_payload: updatedRawPayload })
      .eq('id', savedDecision.id)
      .select('*')
      .maybeSingle();
    if (!updateDecisionError && updatedDecision) finalSavedDecision = updatedDecision;
  }

  const statePayload = await upsertStateFromResult(supabase, refereeResult, finalSavedDecision);
  return { ok: true, evaluated: true, decision: verdict.decision, summary: verdict.summary, settings, schedule: sched, state: statePayload, result: refereeResult, savedDecision: finalSavedDecision, command_centre_handoff: commandCentreHandoff };
}

module.exports = {
  SCANNER_CODE,
  jsonHeaders,
  response,
  getSettings,
  getStatePayload,
  saveSettingsPatch,
  resetSettings,
  runRefereeScan,
  evaluateTradeIdea,
};

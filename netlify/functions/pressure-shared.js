const { createClient } = require('@supabase/supabase-js');

function env(name, fallback='') { return process.env[name] || fallback; }

function supabase() {
  const url = env('SUPABASE_URL');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  return createClient(url, key, { auth: { persistSession: false } });
}

function json(statusCode, body) {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'content-type'
    },
    body: JSON.stringify(body, null, 2)
  };
}

function londonParts(date=new Date()) {
  const tz = env('APP_TIMEZONE', 'Europe/London') || 'Europe/London';
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour12:false,
    year:'numeric',
    month:'2-digit',
    day:'2-digit',
    hour:'2-digit',
    minute:'2-digit',
    second:'2-digit'
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map(p => [p.type, p.value]));
  return {
    ...parts,
    hourNum: Number(parts.hour),
    minuteNum: Number(parts.minute),
    stamp: `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}:${parts.second}`
  };
}

function num(v){ const n = Number(v); return Number.isFinite(n) ? n : null; }
function clamp(n,min=0,max=100){ return Math.max(min, Math.min(max, Math.round(n))); }
function avg(arr){ return arr.length ? arr.reduce((a,b)=>a+b,0)/arr.length : 0; }
function candle(v){ return { datetime:v.datetime, open:num(v.open), high:num(v.high), low:num(v.low), close:num(v.close) }; }
function range(c){ return Math.max(0.00001, c.high-c.low); }
function body(c){ return Math.abs(c.close-c.open); }
function upperWick(c){ return c.high - Math.max(c.open,c.close); }
function lowerWick(c){ return Math.min(c.open,c.close) - c.low; }
function isBull(c){ return c.close>c.open; }
function isBear(c){ return c.close<c.open; }

async function fetchCandles(symbol, interval='1min', outputsize=120) {
  const key = env('TWELVEDATA_API_KEY');
  if (!key) throw new Error('Missing TWELVEDATA_API_KEY');
  const url = new URL('https://api.twelvedata.com/time_series');
  url.searchParams.set('symbol', symbol);
  url.searchParams.set('interval', interval);
  url.searchParams.set('outputsize', String(outputsize));
  url.searchParams.set('apikey', key);
  const res = await fetch(url);
  const data = await res.json();
  if (data.status === 'error' || data.code) throw new Error(data.message || 'Twelve Data error');
  if (!Array.isArray(data.values)) throw new Error('No candle values returned from Twelve Data');
  return data.values.map(candle).filter(c => [c.open,c.high,c.low,c.close].every(Number.isFinite)).reverse();
}

function analyse(candles) {
  const last = candles[candles.length-1];
  const recent = candles.slice(-30);
  const prev = candles.slice(-90,-30);
  const ranges = recent.map(range);
  const prevRanges = prev.map(range);
  const avgRecentRange = avg(ranges);
  const avgPrevRange = avg(prevRanges) || avgRecentRange;
  const recentHigh = Math.max(...recent.map(c=>c.high));
  const recentLow = Math.min(...recent.map(c=>c.low));
  const prevHigh = Math.max(...prev.map(c=>c.high));
  const prevLow = Math.min(...prev.map(c=>c.low));
  const rangeCompression = avgPrevRange ? (1 - avgRecentRange/avgPrevRange) * 100 : 0;
  const recentBox = recentHigh - recentLow;
  const prevBox = prevHigh - prevLow || recentBox;
  const boxCompression = prevBox ? (1 - recentBox/prevBox) * 100 : 0;
  const compressionScore = clamp((rangeCompression*0.55)+(boxCompression*0.45)+35);

  const last10 = candles.slice(-10);
  const bullBodies = last10.filter(isBull).reduce((s,c)=>s+body(c),0);
  const bearBodies = last10.filter(isBear).reduce((s,c)=>s+body(c),0);
  const totalBodies = bullBodies + bearBodies || 1;
  const bullishPressure = clamp((bullBodies/totalBodies)*100 + (last.close > recent[0].open ? 8 : -8));
  const bearishPressure = clamp((bearBodies/totalBodies)*100 + (last.close < recent[0].open ? 8 : -8));

  const bigBodyCount = last10.filter(c => body(c) > avgRecentRange*0.55).length;
  const bodyIntentScore = clamp((bigBodyCount/10)*100 + Math.abs(bullishPressure-bearishPressure)*0.35);
  const volatilityScore = clamp((avgRecentRange/(avgPrevRange || avgRecentRange))*50);
  const expansionThreat = clamp((100-compressionScore)*0.25 + compressionScore*0.45 + bodyIntentScore*0.35);

  const sweptHigh = last10.some(c => c.high > prevHigh && c.close < prevHigh);
  const sweptLow = last10.some(c => c.low < prevLow && c.close > prevLow);
  const failedBreakoutScore = clamp((sweptHigh||sweptLow ? 55:0) + Math.max(upperWick(last),lowerWick(last))/range(last)*35);
  const highsNear = last10.filter(c => Math.abs(c.high-recentHigh) <= avgRecentRange*0.35).length;
  const lowsNear = last10.filter(c => Math.abs(c.low-recentLow) <= avgRecentRange*0.35).length;
  const repeatedAttackScore = clamp(Math.max(highsNear,lowsNear)*14);
  const trapRisk = clamp(failedBreakoutScore*0.65 + repeatedAttackScore*0.35);

  const net = bullishPressure - bearishPressure;
  const direction_bias = Math.abs(net)<12 ? 'Neutral' : net>0 ? 'Bullish Pressure' : 'Bearish Pressure';
  const pressure_score = clamp(Math.max(bullishPressure,bearishPressure)*0.45 + expansionThreat*0.25 + trapRisk*0.2 + repeatedAttackScore*0.1);
  let market_state = 'Neutral';
  if (compressionScore >= 70 && expansionThreat >= 65) market_state = 'Compression — Expansion Threat';
  else if (trapRisk >= 70) market_state = 'Trap Risk / Failed Breakout';
  else if (pressure_score >= 70) market_state = direction_bias;
  else if (compressionScore >= 65) market_state = 'Compression Building';
  const summary = `${market_state}. ${direction_bias}. Pressure ${pressure_score}/100, compression ${compressionScore}/100, trap risk ${trapRisk}/100.`;
  return {
    price:last.close,
    market_state,
    direction_bias,
    pressure_score,
    bullish_pressure:bullishPressure,
    bearish_pressure:bearishPressure,
    compression_score:compressionScore,
    expansion_threat:expansionThreat,
    trap_risk:trapRisk,
    failed_breakout_score:failedBreakoutScore,
    repeated_attack_score:repeatedAttackScore,
    volatility_score:volatilityScore,
    body_intent_score:bodyIntentScore,
    summary,
    raw:{last, recentHigh, recentLow, prevHigh, prevLow, avgRecentRange, avgPrevRange}
  };
}

const DEFAULT_SETTINGS = {
  id: 'default',
  symbol: 'XAU/USD',
  scan_interval_minutes: 15,
  pressure_alert_threshold: 70,
  compression_threshold: 65,
  trap_alert_threshold: 70,
  active_from_hour: 7,
  active_to_hour: 21
};

async function getSettings(db) {
  const { data, error } = await db.from('pressure_settings').select('*').eq('id','default').maybeSingle();
  if (error) throw error;
  if (data) return { ...DEFAULT_SETTINGS, ...data };
  const { data: inserted, error: insertError } = await db.from('pressure_settings').insert(DEFAULT_SETTINGS).select('*').single();
  if (insertError) throw insertError;
  return { ...DEFAULT_SETTINGS, ...inserted };
}

async function performPressureScan({ db, settings=null, mode='manual', trigger=null } = {}) {
  const actualSettings = settings || await getSettings(db);
  const symbol = actualSettings?.symbol || env('DEFAULT_SYMBOL', 'XAU/USD') || 'XAU/USD';
  const candles = await fetchCandles(symbol, '1min', 120);
  const result = analyse(candles);
  const lp = londonParts();
  const row = {
    london_time: lp.stamp,
    symbol,
    ...result,
    raw: {
      ...(result.raw || {}),
      scan_mode: mode,
      trigger: trigger || null,
      settings_snapshot: {
        scan_interval_minutes: Number(actualSettings.scan_interval_minutes || 15),
        pressure_alert_threshold: Number(actualSettings.pressure_alert_threshold || 70),
        compression_threshold: Number(actualSettings.compression_threshold || 65),
        trap_alert_threshold: Number(actualSettings.trap_alert_threshold || 70)
      }
    }
  };
  const { data, error } = await db.from('pressure_scans').insert(row).select('*').single();
  if (error) throw error;
  return data;
}

function minutesBetween(dateA, dateB) {
  return Math.abs(new Date(dateA).getTime() - new Date(dateB).getTime()) / 60000;
}

module.exports = {
  env,
  supabase,
  json,
  londonParts,
  fetchCandles,
  analyse,
  getSettings,
  performPressureScan,
  minutesBetween,
  DEFAULT_SETTINGS
};

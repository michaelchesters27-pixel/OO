const APP_NAME = 'Gold Command Centre';
const SETTINGS_ID = 'default';

function json(statusCode, body) {
  return {
    statusCode,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
      'access-control-allow-headers': 'content-type'
    },
    body: JSON.stringify(body, null, 2)
  };
}

function ok(body = {}) { return json(200, { ok: true, ...body }); }
function fail(message, statusCode = 500, extra = {}) { return json(statusCode, { ok: false, error: message, ...extra }); }

function env(name, fallback = '') {
  const value = process.env[name];
  if (value === undefined || value === null || value === '') return fallback;
  return String(value).trim();
}

function supabaseBase() {
  const rawUrl = env('SUPABASE_URL');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!rawUrl || !key) throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  const url = rawUrl.replace(/\/rest\/v1\/?$/i, '').replace(/\/$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) {
    throw new Error(`Invalid SUPABASE_URL format. Use https://PROJECTREF.supabase.co only. Current value starts: ${url.slice(0, 32)}`);
  }
  if (!key.startsWith('eyJ')) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY does not look like a Supabase JWT. It should start with eyJ.');
  }
  return { url, key };
}

async function sb(path, options = {}) {
  const { url, key } = supabaseBase();
  const headers = {
    apikey: key,
    authorization: `Bearer ${key}`,
    'content-type': 'application/json',
    prefer: options.prefer || 'return=representation',
    ...(options.headers || {})
  };
  const target = `${url}/rest/v1/${path}`;
  let res;
  try {
    res = await fetch(target, { ...options, headers });
  } catch (err) {
    const cause = err && err.cause ? ` Cause: ${err.cause.code || err.cause.message || String(err.cause)}` : '';
    throw new Error(`Network fetch failed when contacting Supabase. Check SUPABASE_URL and that the project is active. Target: ${url}/rest/v1/. ${err.message || err}${cause}`);
  }
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  if (!res.ok) {
    const msg = typeof data === 'string' ? data : (data?.message || data?.error || text || res.statusText);
    throw new Error(`Supabase ${res.status}: ${msg}`);
  }
  return data;
}

async function getSettings() {
  const rows = await sb(`command_settings?id=eq.${SETTINGS_ID}&select=*`, { method: 'GET' });
  if (rows && rows[0]) return rows[0];
  const defaults = defaultSettings();
  const inserted = await sb('command_settings', { method: 'POST', body: JSON.stringify(defaults) });
  return inserted[0] || defaults;
}

function defaultSettings() {
  return {
    id: SETTINGS_ID,
    symbol: env('DEFAULT_SYMBOL', 'XAU/USD'),
    timezone: env('APP_TIMEZONE', 'Europe/London'),
    system_enabled: true,
    pending_expiry_minutes: 30,
    pending_check_interval_minutes: 1,
    triggered_monitor_interval_minutes: 5,
    live_price_refresh_seconds: 10,
    alarm_enabled: true,
    alarm_repeat_seconds: 12,
    accept_caution_as_trade: false,
    price_decimals: 2,
    active_window_enabled: false,
    active_window_1_start: '08:00',
    active_window_1_end: '11:00',
    active_window_2_start: '13:30',
    active_window_2_end: '16:00',
    admin_pin_hint: 'Set COMMAND_ADMIN_PIN in Netlify if required'
  };
}

async function updateSettings(patch) {
  patch.updated_at = new Date().toISOString();
  const rows = await sb(`command_settings?id=eq.${SETTINGS_ID}`, { method: 'PATCH', body: JSON.stringify(patch) });
  return rows[0] || await getSettings();
}

async function getActiveTrade() {
  const rows = await sb('command_trades?status=in.(PENDING,TRIGGERED)&order=created_at.asc&limit=1&select=*', { method: 'GET' });
  return rows?.[0] || null;
}

async function getLatestTrade() {
  const rows = await sb('command_trades?order=created_at.desc&limit=1&select=*', { method: 'GET' });
  return rows?.[0] || null;
}

async function getCounters() {
  const rows = await sb('command_trades?select=status,triggered_at', { method: 'GET' });
  const triggeredTrades = rows.filter(r => ['WIN','LOSS','TRIGGERED'].includes(r.status) || r.triggered_at).length;
  const wins = rows.filter(r => r.status === 'WIN').length;
  const losses = rows.filter(r => r.status === 'LOSS').length;
  const expired = rows.filter(r => r.status === 'EXPIRED').length;
  const cancelled = rows.filter(r => r.status === 'CANCELLED').length;
  const skipped = rows.filter(r => r.status === 'SKIPPED').length;
  const concludedTriggered = wins + losses;
  const winRate = concludedTriggered > 0 ? Number(((wins / concludedTriggered) * 100).toFixed(1)) : 0;
  return { triggered_trades: concludedTriggered, wins, losses, win_rate: winRate, expired, cancelled, skipped };
}

function normalizeDirection(input = {}) {
  const raw = String(input.order_type || input.orderType || input.direction || input.side || '').toUpperCase();
  if (raw.includes('SELL')) return { direction: 'SELL', order_type: 'SELL STOP' };
  if (raw.includes('BUY')) return { direction: 'BUY', order_type: 'BUY STOP' };
  return { direction: null, order_type: null };
}

function asNum(...values) {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue;
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function normalizeIncomingIdea(payload = {}) {
  const referee = payload.referee || payload.decision || payload.referee_decision || payload;
  const trade = payload.trade_idea || payload.trade || payload.idea || referee.trade_idea || referee.trade || payload.trigger || {};
  const pressure = payload.pressure_read || payload.pressure || payload.scan || payload.pressure_scan || {};
  const { direction, order_type } = normalizeDirection({ ...trade, ...referee, ...payload });
  const entry = asNum(trade.entry, trade.entry_price, payload.entry, referee.entry);
  const stop_loss = asNum(trade.stop_loss, trade.sl, trade.stop, payload.stop_loss, payload.sl, payload.stop, referee.stop_loss, referee.stop);
  const take_profit = asNum(trade.take_profit, trade.tp, trade.tp1, trade.target, payload.take_profit, payload.tp, payload.tp1, payload.target, referee.take_profit, referee.tp, referee.target);
  const source = String(trade.source || payload.source || referee.source || trade.scanner || payload.scanner || 'referee').toLowerCase();
  const finalRaw = String(referee.final_decision || referee.decision || payload.final_decision || payload.decision || '').toUpperCase();
  const status = finalRaw.includes('APPROV') || finalRaw.includes('PASS') ? 'APPROVED' : finalRaw.includes('CAUTION') ? 'CAUTION' : finalRaw.includes('WAIT') ? 'WAIT' : finalRaw.includes('BLOCK') ? 'BLOCKED' : 'UNKNOWN';
  return {
    status,
    source,
    symbol: trade.symbol || payload.symbol || referee.symbol || env('DEFAULT_SYMBOL', 'XAU/USD'),
    direction,
    order_type,
    entry,
    stop_loss,
    take_profit,
    scanner_idea_id: String(trade.idea_id || trade.id || payload.idea_id || referee.idea_id || ''),
    referee_decision_id: String(referee.id || payload.referee_decision_id || payload.id || ''),
    referee_summary: referee.summary || payload.summary || referee.reason || payload.reason || '',
    pressure_read: pressure,
    raw_payload: payload
  };
}

function validateStopOrder(idea) {
  const missing = [];
  ['direction', 'order_type', 'entry', 'stop_loss', 'take_profit'].forEach(k => {
    if (idea[k] === null || idea[k] === undefined || idea[k] === '') missing.push(k);
  });
  if (missing.length) return { valid: false, reason: `Missing required fields: ${missing.join(', ')}` };
  if (idea.direction === 'BUY') {
    if (!(idea.stop_loss < idea.entry)) return { valid: false, reason: 'BUY STOP stop loss must be below entry.' };
    if (!(idea.take_profit > idea.entry)) return { valid: false, reason: 'BUY STOP take profit must be above entry.' };
  }
  if (idea.direction === 'SELL') {
    if (!(idea.stop_loss > idea.entry)) return { valid: false, reason: 'SELL STOP stop loss must be above entry.' };
    if (!(idea.take_profit < idea.entry)) return { valid: false, reason: 'SELL STOP take profit must be below entry.' };
  }
  return { valid: true, reason: 'Valid pending stop order geometry.' };
}

async function createTrade(idea, settings, status = 'PENDING', note = '') {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + Number(settings.pending_expiry_minutes || 30) * 60000);
  const row = {
    symbol: idea.symbol,
    source: idea.source,
    direction: idea.direction,
    order_type: idea.order_type,
    entry: idea.entry,
    stop_loss: idea.stop_loss,
    take_profit: idea.take_profit,
    status,
    created_at: now.toISOString(),
    expires_at: status === 'PENDING' ? expiresAt.toISOString() : null,
    scanner_idea_id: idea.scanner_idea_id || null,
    referee_decision_id: idea.referee_decision_id || null,
    referee_summary: idea.referee_summary || note,
    pressure_read: idea.pressure_read || {},
    raw_payload: idea.raw_payload || {},
    note,
    last_checked_at: null,
    next_check_at: status === 'PENDING' ? now.toISOString() : null
  };
  const rows = await sb('command_trades', { method: 'POST', body: JSON.stringify(row) });
  await logEvent('TRADE_RECEIVED', row.symbol, status, note || `Command Centre trade saved as ${status}.`, rows?.[0]?.id || null, row.raw_payload);
  return rows[0];
}

async function updateTrade(id, patch) {
  patch.updated_at = new Date().toISOString();
  const rows = await sb(`command_trades?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  return rows?.[0] || null;
}

async function logEvent(event_type, symbol, status, message, trade_id = null, payload = {}) {
  try {
    await sb('command_events', {
      method: 'POST',
      body: JSON.stringify({ event_type, symbol, status, message, trade_id, payload })
    });
  } catch (err) {
    console.error('logEvent failed', err.message);
  }
}

async function logUsage(kind, endpoint, credits = 1, meta = {}) {
  try {
    await sb('usage_logs', { method: 'POST', body: JSON.stringify({ kind, endpoint, credits, meta }) });
  } catch (err) {
    console.error('logUsage failed', err.message);
  }
}

async function twelveDataTimeSeries(symbol, interval = '1min', outputsize = 3) {
  const apiKey = env('TWELVEDATA_API_KEY');
  if (!apiKey) throw new Error('Missing TWELVEDATA_API_KEY');
  const qs = new URLSearchParams({ symbol, interval, outputsize: String(outputsize), apikey: apiKey, format: 'JSON' });
  const url = `https://api.twelvedata.com/time_series?${qs.toString()}`;
  const res = await fetch(url);
  const data = await res.json();
  await logUsage('twelvedata', 'time_series', 1, { symbol, interval, outputsize, status: data.status || 'ok' });
  if (!res.ok || data.status === 'error') throw new Error(data.message || `Twelve Data ${res.status}`);
  const values = Array.isArray(data.values) ? data.values : [];
  if (!values.length) throw new Error('Twelve Data returned no candle values');
  return values.map(v => ({
    datetime: v.datetime,
    open: Number(v.open),
    high: Number(v.high),
    low: Number(v.low),
    close: Number(v.close)
  })).filter(v => [v.open, v.high, v.low, v.close].every(Number.isFinite));
}

async function latestPrice(symbol) {
  const candles = await twelveDataTimeSeries(symbol, '1min', 2);
  const last = candles[0];
  return { price: last.close, candle: last, candles };
}

function verifyAdminPin(headers, body = {}) {
  const expected = env('COMMAND_ADMIN_PIN', 'admin');
  const given = headers['x-admin-pin'] || headers['X-Admin-Pin'] || body.admin_pin || body.pin || '';
  return String(given) === String(expected);
}

function minutesUntil(dateIso) {
  if (!dateIso) return null;
  return Math.max(0, Math.round((new Date(dateIso).getTime() - Date.now()) / 60000));
}

module.exports = {
  APP_NAME,
  SETTINGS_ID,
  json,
  ok,
  fail,
  env,
  sb,
  getSettings,
  updateSettings,
  getActiveTrade,
  getLatestTrade,
  getCounters,
  normalizeIncomingIdea,
  validateStopOrder,
  createTrade,
  updateTrade,
  logEvent,
  logUsage,
  twelveDataTimeSeries,
  latestPrice,
  verifyAdminPin,
  minutesUntil
};

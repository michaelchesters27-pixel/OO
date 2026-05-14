const { supabase, json, getSettings, performPressureScan, env } = require('./pressure-shared');

async function sendToReferee({ scan, trigger }) {
  const siteBase = String(env('COMMAND_SUITE_BASE_URL', env('URL', env('DEPLOY_URL', '')))).replace(/\/$/, '');
  const refereeUrl = String(env('REFEREE_URL', siteBase ? `${siteBase}/.netlify/functions/referee-evaluate` : '')).trim();
  if (!refereeUrl) {
    return { ok: false, skipped: true, reason: 'REFEREE_URL not set and Netlify URL fallback unavailable' };
  }

  const payload = {
    source: trigger?.source || trigger?.scanner || trigger?.scanner_code || null,
    scanner_code: trigger?.scanner_code || null,
    symbol: trigger?.symbol || trigger?.pair || scan?.symbol || 'XAU/USD',
    pair: trigger?.pair || trigger?.symbol || scan?.symbol || 'XAU/USD',
    direction: trigger?.direction || null,
    setup_type: trigger?.setup_type || trigger?.setupType || null,
    idea_id: trigger?.idea_id || trigger?.id || trigger?.idea_fingerprint || trigger?.fingerprint || null,
    idea_fingerprint: trigger?.idea_fingerprint || trigger?.fingerprint || null,
    entry: trigger?.entry ?? null,
    stop: trigger?.stop ?? trigger?.stop_loss ?? null,
    target: trigger?.target ?? null,
    tp1: trigger?.tp1 ?? trigger?.target ?? null,
    tp2: trigger?.tp2 ?? null,
    rr: trigger?.rr ?? null,
    session: trigger?.session || null,
    scanner_state: trigger?.state || null,
    scanner_summary: trigger?.summary || null,
    trade_idea: trigger || {},
    pressure_scan_id: scan?.id || null,
    pressure_read: {
      id: scan?.id || null,
      created_at: scan?.created_at || null,
      london_time: scan?.london_time || null,
      symbol: scan?.symbol || null,
      price: scan?.price ?? null,
      market_state: scan?.market_state || null,
      direction_bias: scan?.direction_bias || null,
      pressure_score: scan?.pressure_score ?? null,
      bullish_pressure: scan?.bullish_pressure ?? null,
      bearish_pressure: scan?.bearish_pressure ?? null,
      compression_score: scan?.compression_score ?? null,
      expansion_threat: scan?.expansion_threat ?? null,
      trap_risk: scan?.trap_risk ?? null,
      failed_breakout_score: scan?.failed_breakout_score ?? null,
      repeated_attack_score: scan?.repeated_attack_score ?? null,
      volatility_score: scan?.volatility_score ?? null,
      intent_score: scan?.body_intent_score ?? null,
      body_intent_score: scan?.body_intent_score ?? null,
      summary: scan?.summary || null,
      raw: scan?.raw || null
    }
  };

  try {
    const res = await fetch(refereeUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const text = await res.text().catch(() => '');
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch (_) { parsed = null; }
    return {
      ok: res.ok,
      status: res.status,
      url: refereeUrl,
      response: parsed || text.slice(0, 2000)
    };
  } catch (error) {
    return { ok: false, error: error?.message || String(error), url: refereeUrl };
  }
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return json(200, { ok:true });

  try {
    const db = supabase();
    const settings = await getSettings(db);
    let trigger = {};

    if (event.httpMethod === 'POST') {
      trigger = JSON.parse(event.body || '{}');
    } else {
      trigger = event.queryStringParameters || {};
    }

    const scan = await performPressureScan({ db, settings, mode: 'event_triggered', trigger });
    const referee = await sendToReferee({ scan, trigger });

    // Store the Referee handoff result on the pressure scan raw payload for debugging/history.
    if (scan?.id) {
      const updatedRaw = { ...(scan.raw || {}), referee_handoff: referee };
      await db.from('pressure_scans').update({ raw: updatedRaw }).eq('id', scan.id);
      scan.raw = updatedRaw;
    }

    return json(200, {
      ok:true,
      app_name:'XAUUSD Pressure Scanner',
      mode:'event_triggered',
      message:'Pressure read triggered by scanner event',
      trigger,
      scan,
      referee
    });
  } catch (e) {
    return json(500, { ok:false, app_name:'XAUUSD Pressure Scanner', error:e.message });
  }
};

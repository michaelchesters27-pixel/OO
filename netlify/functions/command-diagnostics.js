
const { json, env, sb } = require('./command-utils');

function mask(v) {
  if (!v) return null;
  const s = String(v).trim();
  if (s.length <= 10) return `${s.slice(0,2)}***`;
  return `${s.slice(0,6)}...${s.slice(-4)}`;
}

exports.handler = async () => {
  const rawUrl = env('SUPABASE_URL');
  const normalizedUrl = rawUrl ? rawUrl.replace(/\/rest\/v1\/?$/i, '').replace(/\/$/, '') : '';
  const serviceRole = env('SUPABASE_SERVICE_ROLE_KEY');
  const twelve = env('TWELVEDATA_API_KEY');
  const result = {
    ok: true,
    env: {
      SUPABASE_URL_present: !!rawUrl,
      SUPABASE_URL_normalized: normalizedUrl || null,
      SUPABASE_URL_has_rest_v1: /\/rest\/v1\/?$/i.test(rawUrl || ''),
      SUPABASE_SERVICE_ROLE_KEY_present: !!serviceRole,
      SUPABASE_SERVICE_ROLE_KEY_starts_eyJ: serviceRole ? serviceRole.startsWith('eyJ') : false,
      SUPABASE_SERVICE_ROLE_KEY_length: serviceRole ? serviceRole.length : 0,
      TWELVEDATA_API_KEY_present: !!twelve,
      TWELVEDATA_API_KEY_masked: mask(twelve),
      APP_TIMEZONE: env('APP_TIMEZONE') || null,
      DEFAULT_SYMBOL: env('DEFAULT_SYMBOL') || null,
      COMMAND_ADMIN_PIN_present: !!env('COMMAND_ADMIN_PIN')
    },
    supabase_test: null
  };
  try {
    const rows = await sb('command_settings?select=id,symbol,timezone&limit=1', { method: 'GET' });
    result.supabase_test = { ok: true, rows };
  } catch (err) {
    result.ok = false;
    result.supabase_test = { ok: false, error: err.message || String(err) };
  }
  return json(200, result);
};

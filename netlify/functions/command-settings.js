const { ok, fail, getSettings, updateSettings, verifyAdminPin } = require('./command-utils');

exports.handler = async (event) => {
  try {
    if (event.httpMethod === 'OPTIONS') return ok({});
    if (event.httpMethod === 'GET') {
      const settings = await getSettings();
      return ok({ settings });
    }
    if (event.httpMethod !== 'POST') return fail('Method not allowed', 405);
    const body = event.body ? JSON.parse(event.body) : {};
    if (!verifyAdminPin(event.headers || {}, body)) return fail('Admin PIN required', 401);
    const allowed = [
      'system_enabled','pending_expiry_minutes','pending_check_interval_minutes','triggered_monitor_interval_minutes',
      'live_price_refresh_seconds','alarm_enabled','alarm_repeat_seconds','accept_caution_as_trade','price_decimals',
      'active_window_enabled','active_window_1_start','active_window_1_end','active_window_2_start','active_window_2_end','symbol'
    ];
    const patch = {};
    for (const key of allowed) {
      if (Object.prototype.hasOwnProperty.call(body, key)) patch[key] = body[key];
    }
    const settings = await updateSettings(patch);
    return ok({ settings });
  } catch (err) {
    return fail(err.message);
  }
};

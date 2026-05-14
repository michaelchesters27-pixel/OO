const { ok, fail, verifyAdminPin, getSettings, updateSettings, getActiveTrade, updateTrade, logEvent, latestPrice } = require('./command-utils');

exports.handler = async (event) => {
  try {
    if (event.httpMethod === 'OPTIONS') return ok({});
    if (event.httpMethod !== 'POST') return fail('Method not allowed', 405);
    const body = event.body ? JSON.parse(event.body) : {};
    if (!verifyAdminPin(event.headers || {}, body)) return fail('Admin PIN required', 401);
    const action = String(body.action || '').toLowerCase();
    const settings = await getSettings();
    const trade = await getActiveTrade();

    if (action === 'ping') {
      return ok({ signed_in: true, message: 'Admin PIN accepted.' });
    }

    if (action === 'turn_on') {
      const updated = await updateSettings({ system_enabled: true });
      await logEvent('ADMIN_SYSTEM_ON', settings.symbol, 'ON', 'Command Centre switched ON by admin.');
      return ok({ settings: updated });
    }
    if (action === 'turn_off') {
      const updated = await updateSettings({ system_enabled: false });
      await logEvent('ADMIN_SYSTEM_OFF', settings.symbol, 'OFF', 'Command Centre switched OFF by admin.');
      return ok({ settings: updated });
    }
    if (action === 'cancel_trade') {
      if (!trade) return ok({ action, message: 'No active trade to cancel.' });
      const updated = await updateTrade(trade.id, { status: 'CANCELLED', outcome: 'ADMIN_CANCELLED', resolved_at: new Date().toISOString(), note: body.reason || 'Cancelled manually by admin.' });
      await logEvent('ADMIN_CANCEL_TRADE', trade.symbol, 'CANCELLED', updated.note, trade.id, { trade });
      return ok({ trade: updated });
    }
    if (action === 'expire_trade') {
      if (!trade) return ok({ action, message: 'No active trade to expire.' });
      const updated = await updateTrade(trade.id, { status: 'EXPIRED', outcome: 'ADMIN_EXPIRED', resolved_at: new Date().toISOString(), note: body.reason || 'Expired manually by admin.' });
      await logEvent('ADMIN_EXPIRE_TRADE', trade.symbol, 'EXPIRED', updated.note, trade.id, { trade });
      return ok({ trade: updated });
    }
    if (action === 'manual_price_check') {
      const price = await latestPrice(settings.symbol || 'XAU/USD');
      await logEvent('ADMIN_PRICE_CHECK', settings.symbol, 'PRICE_CHECK', `Manual price check: ${price.price}`, trade?.id || null, price);
      return ok({ price });
    }
    return fail(`Unknown admin action: ${action}`, 400);
  } catch (err) {
    return fail(err.message);
  }
};

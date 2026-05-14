const { ok, fail, getSettings, getActiveTrade, latestPrice, updateTrade, logEvent } = require('./command-utils');

function shouldCheck(trade, settings) {
  if (!trade.last_checked_at) return true;
  const interval = trade.status === 'TRIGGERED'
    ? Number(settings.triggered_monitor_interval_minutes || 5)
    : Number(settings.pending_check_interval_minutes || 1);
  const elapsed = Date.now() - new Date(trade.last_checked_at).getTime();
  return elapsed >= interval * 60000;
}

function hitEntry(trade, candle) {
  if (trade.direction === 'BUY') return candle.high >= trade.entry;
  if (trade.direction === 'SELL') return candle.low <= trade.entry;
  return false;
}

function hitTP(trade, candle) {
  if (trade.direction === 'BUY') return candle.high >= trade.take_profit;
  if (trade.direction === 'SELL') return candle.low <= trade.take_profit;
  return false;
}

function hitSL(trade, candle) {
  if (trade.direction === 'BUY') return candle.low <= trade.stop_loss;
  if (trade.direction === 'SELL') return candle.high >= trade.stop_loss;
  return false;
}

exports.handler = async () => {
  try {
    const settings = await getSettings();
    if (!settings.system_enabled) return ok({ monitored: false, reason: 'Command Centre is OFF.' });
    const trade = await getActiveTrade();
    if (!trade) return ok({ monitored: false, reason: 'No active Command Centre trade.' });

    const now = new Date();
    if (trade.status === 'PENDING' && trade.expires_at && now > new Date(trade.expires_at)) {
      const expired = await updateTrade(trade.id, { status: 'EXPIRED', outcome: 'EXPIRED_NOT_TRIGGERED', resolved_at: now.toISOString(), note: 'Pending order expired before entry trigger.' });
      await logEvent('TRADE_EXPIRED', trade.symbol, 'EXPIRED', 'Entry did not trigger before countdown expired.', trade.id, { trade });
      return ok({ monitored: true, result: 'EXPIRED', trade: expired });
    }

    if (!shouldCheck(trade, settings)) return ok({ monitored: false, reason: 'Not due for official monitor check yet.', trade });

    const data = await latestPrice(trade.symbol || settings.symbol || 'XAU/USD');
    const candle = data.candle;
    const checkPatch = { last_checked_at: now.toISOString(), last_price: data.price };

    if (trade.status === 'PENDING') {
      if (hitEntry(trade, candle)) {
        const nextCheck = new Date(now.getTime() + Number(settings.triggered_monitor_interval_minutes || 5) * 60000).toISOString();
        const updated = await updateTrade(trade.id, { ...checkPatch, status: 'TRIGGERED', triggered_at: now.toISOString(), next_check_at: nextCheck, note: 'Entry triggered. Countdown and alarm stopped. Trade is now in monitor mode.' });
        await logEvent('TRADE_TRIGGERED', trade.symbol, 'TRIGGERED', `${trade.order_type} entry triggered at ${trade.entry}.`, trade.id, { candle });
        return ok({ monitored: true, result: 'TRIGGERED', trade: updated, candle });
      }
      const nextCheck = new Date(now.getTime() + Number(settings.pending_check_interval_minutes || 1) * 60000).toISOString();
      const updated = await updateTrade(trade.id, { ...checkPatch, next_check_at: nextCheck });
      return ok({ monitored: true, result: 'STILL_PENDING', trade: updated, candle });
    }

    if (trade.status === 'TRIGGERED') {
      const tp = hitTP(trade, candle);
      const sl = hitSL(trade, candle);
      if (tp && sl) {
        const updated = await updateTrade(trade.id, { ...checkPatch, status: 'AMBIGUOUS', outcome: 'AMBIGUOUS_TP_AND_SL_SAME_CANDLE', resolved_at: now.toISOString(), note: 'TP and SL were both touched within the same check candle. Manual review required.' });
        await logEvent('TRADE_AMBIGUOUS', trade.symbol, 'AMBIGUOUS', 'TP and SL touched in the same candle. Manual review required.', trade.id, { candle });
        return ok({ monitored: true, result: 'AMBIGUOUS', trade: updated, candle });
      }
      if (tp) {
        const updated = await updateTrade(trade.id, { ...checkPatch, status: 'WIN', outcome: 'TP_HIT', resolved_at: now.toISOString(), note: 'Take Profit hit. Trade won.' });
        await logEvent('TRADE_WIN', trade.symbol, 'WIN', 'Take Profit hit.', trade.id, { candle });
        return ok({ monitored: true, result: 'WIN', trade: updated, candle });
      }
      if (sl) {
        const updated = await updateTrade(trade.id, { ...checkPatch, status: 'LOSS', outcome: 'SL_HIT', resolved_at: now.toISOString(), note: 'Stop Loss hit. Trade lost.' });
        await logEvent('TRADE_LOSS', trade.symbol, 'LOSS', 'Stop Loss hit.', trade.id, { candle });
        return ok({ monitored: true, result: 'LOSS', trade: updated, candle });
      }
      const nextCheck = new Date(now.getTime() + Number(settings.triggered_monitor_interval_minutes || 5) * 60000).toISOString();
      const updated = await updateTrade(trade.id, { ...checkPatch, next_check_at: nextCheck });
      return ok({ monitored: true, result: 'STILL_TRIGGERED', trade: updated, candle });
    }

    return ok({ monitored: false, reason: `No monitor action for status ${trade.status}.`, trade });
  } catch (err) {
    return fail(err.message);
  }
};

const { ok, fail, getSettings, getActiveTrade, getLatestTrade, getCounters, sb } = require('./command-utils');

exports.handler = async () => {
  try {
    const settings = await getSettings();
    const active_trade = await getActiveTrade();
    const latest_trade = await getLatestTrade();
    const counters = await getCounters();
    const events = await sb('command_events?order=created_at.desc&limit=10&select=*', { method: 'GET' });
    return ok({ app_name: 'Gold Command Centre', settings, active_trade, latest_trade, counters, recent_events: events });
  } catch (err) {
    return fail(err.message);
  }
};

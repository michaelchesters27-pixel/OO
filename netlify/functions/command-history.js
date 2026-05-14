const { ok, fail, sb } = require('./command-utils');

exports.handler = async () => {
  try {
    const trades = await sb('command_trades?order=created_at.desc&limit=80&select=*', { method: 'GET' });
    const events = await sb('command_events?order=created_at.desc&limit=80&select=*', { method: 'GET' });
    return ok({ trades, events });
  } catch (err) {
    return fail(err.message);
  }
};

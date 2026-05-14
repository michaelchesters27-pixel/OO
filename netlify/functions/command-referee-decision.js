const {
  ok, fail, getSettings, getActiveTrade, normalizeIncomingIdea, validateStopOrder, createTrade, logEvent
} = require('./command-utils');

exports.handler = async (event) => {
  try {
    if (event.httpMethod === 'OPTIONS') return ok({});
    if (event.httpMethod === 'GET') {
      return ok({ app_name: 'Gold Command Centre', endpoint: 'referee-decision', message: 'POST Referee-approved trade ideas here.' });
    }
    if (event.httpMethod !== 'POST') return fail('Method not allowed', 405);

    const settings = await getSettings();
    const payload = event.body ? JSON.parse(event.body) : {};
    const idea = normalizeIncomingIdea(payload);

    if (!settings.system_enabled) {
      await logEvent('REFEREE_DECISION_IGNORED', idea.symbol, 'IGNORED', 'Command Centre is OFF.', null, payload);
      return ok({ accepted: false, status: 'IGNORED', reason: 'Command Centre is switched OFF.' });
    }

    const isApproved = idea.status === 'APPROVED' || (settings.accept_caution_as_trade && idea.status === 'CAUTION');
    if (!isApproved) {
      await createTrade(idea, settings, idea.status === 'CAUTION' ? 'CAUTION' : idea.status === 'WAIT' ? 'WAIT' : 'BLOCKED', `Referee decision was ${idea.status}. Not displayed as a Command Centre trade.`);
      return ok({ accepted: false, status: idea.status, reason: 'Only Referee-approved ideas are shown as Command Centre trades.' });
    }

    const geometry = validateStopOrder(idea);
    if (!geometry.valid) {
      await createTrade(idea, settings, 'INVALID', geometry.reason);
      return ok({ accepted: false, status: 'INVALID', reason: geometry.reason });
    }

    const active = await getActiveTrade();
    if (active) {
      await createTrade(idea, settings, 'SKIPPED', `Skipped because active Command Centre trade ${active.id} is ${active.status}.`);
      return ok({ accepted: false, status: 'SKIPPED', reason: 'Active Command Centre trade already exists.', active_trade: active });
    }

    const trade = await createTrade(idea, settings, 'PENDING', 'Referee-approved trade accepted by Command Centre. Waiting for entry trigger.');
    return ok({ accepted: true, status: 'PENDING', trade, message: 'Approved trade idea displayed in Command Centre.' });
  } catch (err) {
    return fail(err.message);
  }
};

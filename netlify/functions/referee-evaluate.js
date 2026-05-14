const { evaluateTradeIdea, response } = require('./referee-lib/referee-engine');

exports.handler = async function handler(event) {
  if (event.httpMethod === 'OPTIONS') return response(200, { ok: true });
  try {
    const body = event.body ? JSON.parse(event.body) : {};
    const result = await evaluateTradeIdea(body);
    return response(200, result);
  } catch (error) {
    return response(500, { ok: false, error: error.message || 'Referee evaluation error' });
  }
};

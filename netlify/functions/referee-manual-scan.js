const { runRefereeScan, response } = require('./referee-lib/referee-engine');

exports.handler = async function handler(event) {
  if (event.httpMethod === 'OPTIONS') return response(200, { ok: true });
  try {
    const result = await runRefereeScan({ trigger: 'FORCE_MANUAL', mode: 'manual' });
    return response(200, result);
  } catch (error) {
    return response(500, { ok: false, error: error.message || 'Manual scan error' });
  }
};

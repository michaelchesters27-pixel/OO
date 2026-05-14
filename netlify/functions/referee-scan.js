const { runRefereeScan, response } = require('./referee-lib/referee-engine');

exports.handler = async function handler(event) {
  if (event.httpMethod === 'OPTIONS') return response(200, { ok: true });
  try {
    const mode = event.queryStringParameters?.mode === 'scheduled' ? 'scheduled' : 'manual';
    const result = await runRefereeScan({ trigger: mode === 'scheduled' ? 'API_SCHEDULED' : 'API_MANUAL', mode });
    return response(200, result);
  } catch (error) {
    return response(500, { ok: false, error: error.message || 'Scan error' });
  }
};

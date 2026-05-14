const { getStatePayload, response } = require('./referee-lib/referee-engine');

exports.handler = async function handler(event) {
  if (event.httpMethod === 'OPTIONS') return response(200, { ok: true });
  try {
    const payload = await getStatePayload();
    return response(200, payload);
  } catch (error) {
    return response(500, { ok: false, error: error.message || 'State error' });
  }
};

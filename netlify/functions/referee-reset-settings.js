const { resetSettings, response } = require('./referee-lib/referee-engine');

exports.handler = async function handler(event) {
  if (event.httpMethod === 'OPTIONS') return response(200, { ok: true });
  if (event.httpMethod !== 'POST') return response(405, { ok: false, error: 'POST required' });

  try {
    const settings = await resetSettings();
    return response(200, { ok: true, settings });
  } catch (error) {
    return response(500, { ok: false, error: error.message || 'Reset settings error' });
  }
};

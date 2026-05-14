const { saveSettingsPatch, response } = require('./referee-lib/referee-engine');

exports.handler = async function handler(event) {
  if (event.httpMethod === 'OPTIONS') return response(200, { ok: true });
  if (event.httpMethod !== 'POST') return response(405, { ok: false, error: 'POST required' });

  try {
    const body = event.body ? JSON.parse(event.body) : {};
    const settings = await saveSettingsPatch(body);
    return response(200, { ok: true, settings });
  } catch (error) {
    return response(500, { ok: false, error: error.message || 'Save settings error' });
  }
};

const { supabase, json, getSettings, performPressureScan } = require('./pressure-shared');

exports.handler = async () => {
  try {
    const db = supabase();
    const settings = await getSettings(db);
    const scan = await performPressureScan({ db, settings, mode: 'manual' });
    return json(200, { ok:true, app_name:'XAUUSD Pressure Scanner', mode:'manual', scan });
  } catch (e) {
    return json(500, { ok:false, app_name:'XAUUSD Pressure Scanner', error:e.message });
  }
};

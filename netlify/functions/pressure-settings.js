const { supabase, json, getSettings } = require('./pressure-shared');

const allowedIntervals = [0,5,10,15,30,60];

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return json(200, { ok:true });
  try {
    const db = supabase();
    if(event.httpMethod === 'POST'){
      const body = JSON.parse(event.body || '{}');
      const update = { id:'default', updated_at:new Date().toISOString() };
      ['symbol','pressure_alert_threshold','compression_threshold','trap_alert_threshold','active_from_hour','active_to_hour'].forEach(k=>{
        if(body[k]!==undefined) update[k]=body[k];
      });
      if (body.scan_interval_minutes !== undefined) {
        const interval = Number(body.scan_interval_minutes);
        if (!allowedIntervals.includes(interval)) throw new Error('Invalid scan interval. Use OFF, 5, 10, 15, 30, or 60 minutes.');
        update.scan_interval_minutes = interval;
      }
      const { data, error } = await db.from('pressure_settings').upsert(update).select('*').single();
      if(error) throw error;
      return json(200, { ok:true, settings:data });
    }
    const data = await getSettings(db);
    return json(200, { ok:true, settings:data });
  } catch(e) { return json(500, { ok:false, error:e.message }); }
};

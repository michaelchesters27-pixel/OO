const { supabase, json, getSettings } = require('./pressure-shared');

exports.handler = async () => {
  try {
    const db = supabase();
    const settings = await getSettings(db);
    const { data: latest, error } = await db.from('pressure_scans').select('*').order('created_at',{ascending:false}).limit(1);
    if (error) throw error;
    return json(200, { ok:true, settings, latest: latest?.[0] || null });
  } catch(e) { return json(500, { ok:false, error:e.message }); }
};

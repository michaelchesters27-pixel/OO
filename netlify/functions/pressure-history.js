const { supabase, json } = require('./pressure-shared');
exports.handler = async () => {
  try {
    const db = supabase();
    const { data, error } = await db.from('pressure_scans').select('*').order('created_at',{ascending:false}).limit(50);
    if(error) throw error;
    return json(200, { ok:true, scans:data });
  } catch(e) { return json(500, { ok:false, error:e.message }); }
};

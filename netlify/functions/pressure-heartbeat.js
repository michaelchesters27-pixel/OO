const { supabase, json, getSettings, performPressureScan, minutesBetween } = require('./pressure-shared');

exports.handler = async () => {
  try {
    const db = supabase();
    const settings = await getSettings(db);
    const interval = Number(settings.scan_interval_minutes ?? 15);

    if (!interval || interval <= 0) {
      return json(200, { ok:true, skipped:true, reason:'Background heartbeat is OFF', interval_minutes: interval });
    }

    const { data: latest, error } = await db.from('pressure_scans').select('created_at,london_time,raw').order('created_at',{ascending:false}).limit(1);
    if (error) throw error;

    const latestScan = latest?.[0] || null;
    if (latestScan) {
      const ageMinutes = minutesBetween(new Date(), latestScan.created_at);
      if (ageMinutes < interval) {
        return json(200, {
          ok:true,
          skipped:true,
          reason:`Last pressure read was ${ageMinutes.toFixed(1)} minutes ago. Waiting for ${interval}-minute heartbeat.`,
          interval_minutes: interval,
          latest_scan_time: latestScan.created_at
        });
      }
    }

    const scan = await performPressureScan({ db, settings, mode: 'heartbeat' });
    return json(200, { ok:true, skipped:false, app_name:'XAUUSD Pressure Scanner', mode:'heartbeat', interval_minutes: interval, scan });
  } catch (e) {
    return json(500, { ok:false, app_name:'XAUUSD Pressure Scanner', error:e.message });
  }
};

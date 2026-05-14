-- XAUUSD Pressure Scanner V2 upgrade
-- Adds/keeps the adjustable heartbeat setting and sets the default to 15 minutes.

alter table pressure_settings
  add column if not exists scan_interval_minutes int not null default 15;

update pressure_settings
set scan_interval_minutes = 15,
    updated_at = now()
where id = 'default'
  and (scan_interval_minutes is null or scan_interval_minutes = 5);

insert into pressure_settings(id, scan_interval_minutes)
values('default', 15)
on conflict(id) do nothing;

-- pressure_scans already has raw jsonb. V2 stores scan_mode and trigger details inside raw.
alter table pressure_scans
  add column if not exists raw jsonb;

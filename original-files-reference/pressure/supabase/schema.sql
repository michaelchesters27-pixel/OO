create table if not exists pressure_settings (
  id text primary key default 'default',
  symbol text not null default 'XAU/USD',
  scan_interval_minutes int not null default 15,
  pressure_alert_threshold int not null default 70,
  compression_threshold int not null default 65,
  trap_alert_threshold int not null default 70,
  active_from_hour int not null default 7,
  active_to_hour int not null default 21,
  updated_at timestamptz default now()
);

insert into pressure_settings(id, scan_interval_minutes)
values('default', 15)
on conflict(id) do update
set scan_interval_minutes = coalesce(pressure_settings.scan_interval_minutes, 15),
    updated_at = now();

create table if not exists pressure_scans (
  id bigserial primary key,
  created_at timestamptz default now(),
  london_time text,
  symbol text not null,
  price numeric,
  market_state text,
  direction_bias text,
  pressure_score int,
  bullish_pressure int,
  bearish_pressure int,
  compression_score int,
  expansion_threat int,
  trap_risk int,
  failed_breakout_score int,
  repeated_attack_score int,
  volatility_score int,
  body_intent_score int,
  summary text,
  raw jsonb
);

create index if not exists pressure_scans_created_at_idx on pressure_scans(created_at desc);

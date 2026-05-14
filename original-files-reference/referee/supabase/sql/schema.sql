create extension if not exists pgcrypto;

create table if not exists referee_settings (
  id integer primary key default 1,
  settings jsonb not null,
  updated_at timestamptz not null default now(),
  constraint referee_settings_singleton check (id = 1)
);

create table if not exists referee_state (
  id integer primary key default 1,
  scanner_code text not null default 'GOLD_REFEREE_V3',
  symbol text not null default 'XAU/USD',
  status text not null default 'WAITING',
  session_name text,
  bias_label text,
  bullish_score integer,
  bearish_score integer,
  priority_label text,
  liquidity_score integer,
  expansion_score integer,
  final_decision text,
  summary text,
  reasons jsonb,
  market_snapshot jsonb,
  latest_event_decision jsonb,
  last_scan_time timestamptz,
  next_scan_time timestamptz,
  raw_payload jsonb,
  updated_at timestamptz not null default now(),
  constraint referee_state_singleton check (id = 1)
);

create table if not exists referee_runs (
  id uuid primary key default gen_random_uuid(),
  scanner_code text not null default 'GOLD_REFEREE_V3',
  symbol text not null default 'XAU/USD',
  trigger_type text not null,
  status text not null,
  session_name text,
  bias_label text,
  bullish_score integer,
  bearish_score integer,
  priority_label text,
  liquidity_score integer,
  expansion_score integer,
  final_decision text,
  summary text,
  reasons jsonb,
  market_snapshot jsonb,
  raw_payload jsonb,
  scan_time timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists referee_decisions (
  id uuid primary key default gen_random_uuid(),
  scanner_code text not null default 'GOLD_REFEREE_V3',
  symbol text not null default 'XAU/USD',
  source_scanner text,
  source_idea_id text,
  direction text,
  decision text not null,
  verdict text,
  summary text,
  reasons jsonb,
  trade_idea jsonb,
  pressure_read jsonb,
  referee_snapshot jsonb,
  raw_payload jsonb,
  created_at timestamptz not null default now()
);

alter table referee_state add column if not exists latest_event_decision jsonb;

create index if not exists referee_runs_scan_time_idx on referee_runs (scan_time desc);
create index if not exists referee_runs_status_idx on referee_runs (status);
create index if not exists referee_runs_bias_idx on referee_runs (bias_label);
create index if not exists referee_runs_priority_idx on referee_runs (priority_label);
create index if not exists referee_decisions_created_at_idx on referee_decisions (created_at desc);
create index if not exists referee_decisions_decision_idx on referee_decisions (decision);
create index if not exists referee_decisions_source_scanner_idx on referee_decisions (source_scanner);

alter table referee_settings enable row level security;
alter table referee_state enable row level security;
alter table referee_runs enable row level security;
alter table referee_decisions enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'referee_settings' and policyname = 'Public read referee_settings'
  ) then
    create policy "Public read referee_settings" on referee_settings for select using (true);
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'referee_state' and policyname = 'Public read referee_state'
  ) then
    create policy "Public read referee_state" on referee_state for select using (true);
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'referee_runs' and policyname = 'Public read referee_runs'
  ) then
    create policy "Public read referee_runs" on referee_runs for select using (true);
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'referee_decisions' and policyname = 'Public read referee_decisions'
  ) then
    create policy "Public read referee_decisions" on referee_decisions for select using (true);
  end if;
end $$;

insert into referee_settings (id, settings, updated_at)
values (
  1,
  '{
    "scannerCode":"GOLD_REFEREE_V3",
    "symbol":"XAU/USD",
    "timezone":"Europe/London",
    "refereeEnabled":true,
    "runOutsideWindows":false,
    "allowEventTriggersOutsideWindows":false,
    "weekendScanning":false,
    "window1Enabled":true,
    "window1Start":"08:00",
    "window1End":"11:00",
    "window2Enabled":true,
    "window2Start":"13:30",
    "window2End":"16:00",
    "scanIntervalMinutes":15,
    "scoreExpiryMinutes":20,
    "minBiasConfirm":65,
    "minPriorityConfirm":65,
    "neutralBand":8,
    "h1EmaFast":20,
    "h1EmaSlow":50,
    "m15EmaFast":20,
    "m15EmaSlow":50,
    "atrLength":14,
    "sweepLookbackCandles":4,
    "structureLookbackCandles":24,
    "expansionLookbackCandles":8,
    "asiaStart":"00:00",
    "asiaEnd":"08:00",
    "maxTrapRiskCaution":62,
    "maxTrapRiskBlock":78,
    "minPressureAgreement":58,
    "maxEntryDriftR":0.75
  }'::jsonb,
  now()
)
on conflict (id) do nothing;

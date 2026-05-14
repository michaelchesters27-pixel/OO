create extension if not exists pgcrypto;

alter table referee_state add column if not exists latest_event_decision jsonb;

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

create index if not exists referee_decisions_created_at_idx on referee_decisions (created_at desc);
create index if not exists referee_decisions_decision_idx on referee_decisions (decision);
create index if not exists referee_decisions_source_scanner_idx on referee_decisions (source_scanner);

alter table referee_decisions enable row level security;

do $$
begin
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
on conflict (id) do update
set settings = referee_settings.settings || excluded.settings,
    updated_at = now();

# XAUUSD Pressure Scanner V2 — Adjustable Heartbeat + Event Trigger Ready

This version keeps the Pressure Scanner running server-side from Netlify, even when your laptop/browser is closed.

## What changed in V2

- Background scan interval is now controlled from the dashboard.
- Default heartbeat is 15 minutes.
- Options: OFF, 5, 10, 15, 30, 60 minutes.
- Added event trigger endpoint for Liquidity/Expansion scanners:
  - `/api/trigger-pressure-read`
- Manual scan remains available:
  - `/api/scan`
- Netlify scheduled heartbeat runs every 5 minutes, but only performs a real pressure scan when the selected interval is due.

## Required Netlify environment variables

- `TWELVEDATA_API_KEY`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `APP_TIMEZONE=Europe/London`
- `DEFAULT_SYMBOL=XAU/USD`

No extra variable is needed for the trigger endpoint in this version.

## Supabase

If this is a new Pressure Scanner Supabase project, run:

`supabase/schema.sql`

If upgrading the existing Pressure Scanner project, run:

`supabase/upgrade-v2-pressure-trigger.sql`

## How the event trigger works

Later, Liquidity and Expansion will call:

`https://YOUR-PRESSURE-SCANNER.netlify.app/api/trigger-pressure-read`

with trade idea details. Example POST body:

```json
{
  "source": "liquidity",
  "symbol": "XAU/USD",
  "direction": "BUY",
  "setup_type": "liquidity_sweep",
  "idea_id": "trade_123",
  "entry": 3342.10,
  "stop": 3337.50,
  "tp1": 3348.90,
  "tp2": 3354.20
}
```

The Pressure Scanner then runs immediately and stores the pressure read with the trigger details inside the `raw` JSON field.

## Test links

- `/api/status`
- `/api/scan`
- `/api/heartbeat`
- `/api/history`
- `/api/settings`
- `/api/trigger-pressure-read`


## V3 Referee handoff

Add this Netlify environment variable to the Pressure Scanner project when wiring Pressure → Referee:

```env
REFEREE_URL=https://refereeversion2.netlify.app/api/evaluate
```

Only event-triggered pressure reads are sent to the Referee. Background heartbeat scans remain history/context only.

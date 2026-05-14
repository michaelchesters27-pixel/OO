# Gold Command Centre V1

Premium final trade-delivery dashboard for Referee-approved XAU/USD ideas.

## Core rules

- Only Referee-approved ideas are displayed as valid Command Centre trades.
- One active trade slot only.
- Trade ideas are pending stop orders only: BUY STOP or SELL STOP.
- Display: Entry, Stop Loss, Take Profit only. No TP2.
- While pending, status is NOT TRIGGERED YET and a countdown runs.
- Alarm repeats while the pending countdown is active.
- When entry triggers, alarm and countdown stop.
- Triggered trade enters monitor mode.
- Default triggered-trade monitoring interval is 5 minutes.
- TP hit = WIN.
- SL hit = LOSS.
- Entry not triggered before expiry = EXPIRED / NOT TRIGGERED and does not count as win/loss.
- Wins/losses/triggered trades/win rate/expired counters are visible on the main dashboard.
- All adjustable settings are behind Admin.

## Required Netlify environment variables

```env
TWELVEDATA_API_KEY=your_twelve_data_key
SUPABASE_URL=https://your-command-centre-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
APP_TIMEZONE=Europe/London
DEFAULT_SYMBOL=XAU/USD
```

Optional admin PIN:

```env
COMMAND_ADMIN_PIN=choose-a-private-pin
```

If COMMAND_ADMIN_PIN is not set, the default admin PIN is `admin`.

## Referee variable needed

Add this to the Gold Referee V2 Netlify project once Command Centre is live:

```env
COMMAND_CENTRE_URL=https://your-command-centre-site.netlify.app/api/referee-decision
```

## Supabase setup

For a new Supabase project, run:

```text
supabase/sql/schema.sql
```

## Test links

```text
/api/status
/api/price
/api/monitor
/api/history
/api/settings
/api/referee-decision
```

## Referee handoff endpoint

The Referee should POST approved decisions to:

```text
/api/referee-decision
```

Expected fields can be flexible, but the Command Centre needs at minimum:

```json
{
  "decision": "APPROVED",
  "source": "liquidity",
  "symbol": "XAU/USD",
  "direction": "BUY",
  "entry": 4689.50,
  "stop": 4684.20,
  "target": 4697.45
}
```

The system normalises `tp`, `tp1`, `target`, or `take_profit` into the single Take Profit field.


Diagnostics endpoint: /api/diagnostics checks env presence and Supabase connectivity without exposing secrets.

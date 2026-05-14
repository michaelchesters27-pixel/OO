# Gold Referee V3

Brand-new Referee for the XAU/USD scanner ecosystem, now wired to send exact APPROVED ideas to Gold Command Centre.

## Core job

The Referee does two things:

1. **Live XAU/USD Bias + Scanner Priority**
   - Bullish / Bearish / Neutral bias
   - Liquidity Sweep vs Expansion Continuation priority
   - Independent Twelve Data validation

2. **Event-based Trade Idea Judging**
   - Pressure Scanner sends a trade idea package to `/api/evaluate`
   - Referee runs its own fresh Twelve Data scan
   - Referee returns: APPROVED, APPROVED_WITH_CAUTION, CAUTION, BLOCKED, or IGNORED

## OFF rule

OFF means fully off.

When Referee is OFF:
- no background scans
- no bias updates
- no priority updates
- no event-triggered evaluations
- Pressure Scanner trigger events are ignored

## Runtime settings

Dashboard controls:
- Referee ON/OFF
- Window 1 ON/OFF, start and end
- Window 2 ON/OFF, start and end
- Scan interval: 5 / 10 / 15 / 30 / 60 minutes
- Run outside windows ON/OFF
- Allow event triggers outside windows ON/OFF
- Weekend scanning ON/OFF
- Bias and priority thresholds
- Trap risk caution/block thresholds

Default:
- ON
- Window 1: 08:00–11:00 Europe/London
- Window 2: 13:30–16:00 Europe/London
- Scan interval: 15 minutes
- Event triggers outside windows: OFF

## Netlify environment variables

Required:

```txt
TWELVEDATA_API_KEY=your_twelve_data_key
SUPABASE_URL=https://your-referee-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_referee_service_role_key
APP_TIMEZONE=Europe/London
DEFAULT_SYMBOL=XAU/USD
COMMAND_CENTRE_URL=https://thecommandcentre.netlify.app/api/referee-decision
```

`TWELVE_DATA_API_KEY` is also supported for backwards compatibility, but use `TWELVEDATA_API_KEY` going forward.

## Supabase

For a brand-new Referee Supabase project, run:

```txt
supabase/sql/schema.sql
```

For an existing old Referee Supabase project, run:

```txt
supabase/sql/upgrade-referee-v2.sql
```

## Test links

Replace `YOUR-REFEREE.netlify.app` with your real URL.

```txt
https://YOUR-REFEREE.netlify.app/api/state
https://YOUR-REFEREE.netlify.app/api/status
https://YOUR-REFEREE.netlify.app/api/scan
https://YOUR-REFEREE.netlify.app/api/manual-scan
https://YOUR-REFEREE.netlify.app/api/settings
https://YOUR-REFEREE.netlify.app/api/history
```

Event endpoint used by Pressure Scanner:

```txt
https://YOUR-REFEREE.netlify.app/api/evaluate
```

## Pressure Scanner variable needed later

Add this to the Pressure Scanner Netlify variables:

```txt
REFEREE_URL=https://YOUR-REFEREE.netlify.app/api/evaluate
```

Then Pressure Scanner can send:

```txt
Liquidity / Expansion idea + Pressure read → Referee evaluate endpoint
```

## Event payload shape

The Referee accepts flexible payloads. Preferred:

```json
{
  "trade_idea": {
    "source": "liquidity",
    "symbol": "XAU/USD",
    "direction": "BUY",
    "setup_type": "liquidity_sweep",
    "idea_id": "abc123",
    "entry": 3342.1,
    "stop": 3337.5,
    "tp1": 3348.9,
    "tp2": 3354.2
  },
  "pressure_read": {
    "pressure_score": 68,
    "bullish_pressure": 72,
    "bearish_pressure": 28,
    "compression_score": 55,
    "expansion_threat": 65,
    "trap_risk": 34,
    "intent_score": 75,
    "market_state": "Bullish pressure"
  }
}
```

## V3 Command Centre handoff

Referee V3 sends **only exact APPROVED** event decisions to the Gold Command Centre.

Flow:

```txt
Pressure Scanner → Referee /api/evaluate
Referee evaluates with Twelve Data
If decision = APPROVED
Referee POSTs immediately to COMMAND_CENTRE_URL
Command Centre accepts only if its active trade slot is free
```

Add this variable to the Referee Netlify project:

```txt
COMMAND_CENTRE_URL=https://thecommandcentre.netlify.app/api/referee-decision
```

Important:

- BLOCKED, WAIT, CAUTION, IGNORED, and APPROVED_WITH_CAUTION are **not** sent as live Command Centre trades.
- If Command Centre already has an active/pending/triggered trade, it will log the new approved idea as skipped.
- No Supabase database change is required for this V3 handoff.

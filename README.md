# Gold Scanner Suite - Combined Site

This package combines all five uploaded projects into one Netlify site:

1. `/command-centre/` - Gold Command Centre
2. `/gold-referee/` - Gold Referee
3. `/pressure-scanner/` - XAUUSD Pressure Scanner
4. `/expansion-scanner/` - XAUUSD Expansion Continuation Scanner
5. `/liquidity-scanner/` - XAUUSD Liquidity Sweep Scanner

The root `/` page is now a main hub with buttons to open each tool.

## Important implementation details

The original files all used overlapping Netlify function names such as `status`, `settings`, `history`, and `manual-scan`. In this combined version every backend function is namespaced:

- Command Centre: `command-status`, `command-monitor`, `command-referee-decision`, etc.
- Referee: `referee-state`, `referee-evaluate`, `referee-scheduled-scan`, etc.
- Pressure: `pressure-status`, `pressure-trigger-pressure-read`, `pressure-heartbeat`, etc.
- Expansion: `expansion-state`, `expansion-manual-scan`, `expansion-scan-active`, etc.
- Liquidity: `liquidity-state`, `liquidity-manual-scan`, `liquidity-scan-active`, etc.

The scanner singleton IDs were also separated so Liquidity and Expansion can share one Supabase project:

- Liquidity scanner uses `scanner_settings.id = 1` and `scanner_state.id = 1`
- Expansion scanner uses `scanner_settings.id = 2` and `scanner_state.id = 2`

## Supabase setup

Use a NEW Supabase project and run:

`supabase/sql/combined-schema.sql`

## Netlify environment variables

Minimum required variables:

```text
SUPABASE_URL=your Supabase project URL
SUPABASE_SERVICE_ROLE_KEY=your service role key
TWELVEDATA_API_KEY=your Twelve Data API key
APP_TIMEZONE=Europe/London
DEFAULT_SYMBOL=XAU/USD
COMMAND_ADMIN_PIN=choose your admin pin
```

Optional internal handoff variables are no longer strictly required on Netlify because the combined site falls back to Netlify's own site URL:

```text
PRESSURE_SCANNER_URL=https://your-site.netlify.app/.netlify/functions/pressure-trigger-pressure-read
REFEREE_URL=https://your-site.netlify.app/.netlify/functions/referee-evaluate
COMMAND_CENTRE_URL=https://your-site.netlify.app/.netlify/functions/command-referee-decision
COMMAND_SUITE_BASE_URL=https://your-site.netlify.app
```

If Netlify does not expose the site URL during a test/deploy preview, set `COMMAND_SUITE_BASE_URL` manually.

## Handoff flow

Liquidity / Expansion scanner creates idea → `pressure-trigger-pressure-read` → `referee-evaluate` → `command-referee-decision` → Command Centre displays only accepted/approved idea.

## Deploy

Upload this ZIP/folder to Netlify or connect it through GitHub. Netlify will use:

- Publish folder: `public`
- Functions folder: `netlify/functions`
- Build command: `npm run build`

# Trip Planner MCP server

This folder makes the Trip Planner usable by AI agents. An agent connects to this
[Model Context Protocol](https://modelcontextprotocol.io) (MCP) server, plans a trip in chat,
and saves it to your Trip Planner account. You then open the trip link on the website.

Example chat: "Plan a 4-day, 3-night trip to Batam from 15 January 2027."
The agent makes the trip, adds the hotel, the ferry, the stops with times, meals, tasks and costs,
and gives you a link such as `https://lihsheng.github.io/trip-planner/?plan=<trip id>`.

- Protocol: MCP 2026-07-28 (the latest), with the official TypeScript SDK v2
  (`@modelcontextprotocol/server`). Clients that use the 2025 protocol also work.
- Transport: Streamable HTTP as a Supabase Edge Function, for agents that connect by URL
  (claude.ai, the Claude apps, Claude Code). Stdio also works, for local agents.
- Data: the same Supabase tables, row security and save function as the website.
  The agent sees and changes only the trips that your account can.

## Set up

You need Node.js 22.18 or later and the repository with its packages (`npm ci`).

1. Sign the server in to your account. Use the email that you use on the website.

   ```sh
   npm run mcp:login
   ```

   Supabase sends a sign-in email. Paste the code from the email, or copy the sign-in link
   (do not open it) and paste the link. If you opened the link, paste the address that the
   website opened. The login does not make a new account.

   The session is saved in `~/.trip-planner-mcp/session.json` (only your user can read it).
   It is separate from the website sign-in. Set `TRIP_PLANNER_SESSION_FILE` to use another file.

2. Connect your agent. Use the full path of your repository folder.

   Claude Code:

   ```sh
   claude mcp add trip-planner -- node --import /path/to/trip-planner/mcp/register.ts /path/to/trip-planner/mcp/stdio.ts
   ```

   Claude Desktop and other clients (JSON config):

   ```json
   {
     "mcpServers": {
       "trip-planner": {
         "command": "node",
         "args": ["--import", "/path/to/trip-planner/mcp/register.ts", "/path/to/trip-planner/mcp/stdio.ts"]
       }
     }
   }
   ```

3. Ask the agent to plan a trip.

### Settings

| Variable | Default | Use |
| --- | --- | --- |
| `TRIP_PLANNER_APP_URL` | `https://lihsheng.github.io/trip-planner/` | Website address for the trip links. |
| `TRIP_PLANNER_SESSION_FILE` | `~/.trip-planner-mcp/session.json` | Where the sign-in session is saved. |
| `TRIP_PLANNER_NOMINATIM_URL` | `https://nominatim.openstreetmap.org` | Place search service for `find_places`. |

The Supabase project is the same default project as the website (`src/lib/supabaseConfig.ts`).

## Remote server on Supabase

The same server runs as the Supabase Edge Function `trip-planner-mcp`. Nothing else to host.
Agents connect to:

```
https://elqiycppfiafleglqkla.supabase.co/functions/v1/trip-planner-mcp
```

### How sign-in works

The function uses the OAuth 2.1 server that Supabase Auth has, as the MCP authorization spec asks.

1. The agent calls the function with no token. The function answers 401 and points to its
   protected resource metadata (`<function URL>/.well-known/oauth-protected-resource`).
   That metadata names Supabase Auth (`https://<project>.supabase.co/auth/v1`) as the
   authorization server.
2. The agent registers itself with Supabase Auth and sends you to sign in.
3. Supabase Auth opens the consent page on the website (`<site>/oauth/consent?authorization_id=...`).
   You sign in with your email if you are not signed in, check which app asks and where the
   answer goes, and press Allow or Deny.
4. The agent gets a Supabase access token for your account and sends it with each call.

Protection of your data:

- The function accepts only tokens that Supabase Auth gave to an OAuth app (they have a
  `client_id` claim). A normal website session token is refused.
- For each call it checks the token with Supabase Auth (`/auth/v1/user`), so a signed-out or
  removed session stops working at once. It also checks the issuer and the expiry time.
- Every read and write goes through the Supabase REST API with your token, so row level
  security gives the agent only the trips that your account can see.
- The function keeps nothing between calls and needs no secrets. The publishable key is the
  same public key as the website uses.
- Supabase tokens always have the audience `authenticated`, so the function cannot check that a
  token was made for this server (RFC 8707). The `client_id` check is the nearest replacement:
  any app that you allow can call this server as you, as long as you allow it.

### Deploy

These steps change your live Supabase project. Do them yourself, once.

1. In the Supabase dashboard, open Authentication > OAuth Server.
   - Turn on the OAuth 2.1 server.
   - Set the Authorization Path to `/oauth/consent`.
   - Turn on dynamic client registration. Claude registers itself this way.
2. In Authentication > URL Configuration, check that the Site URL is the website
   (`https://lihsheng.github.io/trip-planner`) and that the redirect URLs allow
   `https://lihsheng.github.io/trip-planner/**`. The consent page is `<Site URL>/oauth/consent`.
3. Recommended: in Project Settings > JWT Keys, use an asymmetric signing key (RS256 or ES256).
4. Publish the website with this change, the same way that you publish it now. The consent
   page is part of the website.
5. Build and deploy the function:

   ```sh
   npm ci
   npm run mcp:edge:build
   npx supabase login
   npx supabase link --project-ref elqiycppfiafleglqkla
   npx supabase functions deploy trip-planner-mcp --no-verify-jwt
   ```

   `--no-verify-jwt` is needed because the function itself checks the OAuth token and must
   answer requests that have no token with the 401 that starts the sign-in.
   `supabase/config.toml` also sets `verify_jwt = false` for this function.

Do not run `supabase config push` for these settings. The OAuth server settings are not in
`supabase/config.toml`, so a push could turn them off again.

Function secrets are not needed. Optional settings, as function secrets:

| Variable | Default | Use |
| --- | --- | --- |
| `MCP_RESOURCE_URL` | `https://<project>.supabase.co/functions/v1/trip-planner-mcp` | Public URL of the function, if you use a custom domain. |
| `MCP_AUTH_ISSUER` | `https://<project>.supabase.co/auth/v1` | Token issuer, if you use a custom domain. |
| `TRIP_PLANNER_APP_URL` | `https://lihsheng.github.io/trip-planner/` | Website address for the trip links. |
| `TRIP_PLANNER_NOMINATIM_URL` | `https://nominatim.openstreetmap.org` | Place search service for `find_places`. |

### Connect an agent to the remote server

- claude.ai and the Claude apps: Settings > Connectors > Add custom connector. Name it
  Trip Planner and paste the function URL. Press Connect and sign in.
- Claude Code:

  ```sh
  claude mcp add --transport http trip-planner https://elqiycppfiafleglqkla.supabase.co/functions/v1/trip-planner-mcp
  ```

  Then run `/mcp` in Claude Code and choose Authenticate.

To stop an app, remove the connector in the app. To end its access on the server side too,
delete the app's OAuth client in the Supabase dashboard (Authentication > OAuth Apps).

## How an agent knows what to do

The server gives the agent the know-how in three ways, so that it works in any client:

- The **`plan-trip` skill** ([skills/plan-trip/SKILL.md](skills/plan-trip/SKILL.md)), served
  with the MCP skills extension (`skills/list`, `skill://plan-trip/SKILL.md`).
- The **`get_planning_guide` tool**, which returns the same guide, for clients without skills.
- The **`plan_trip` prompt**, which starts a planning chat with the guide included.

The server instructions also tell the agent the usual tool order.

## Tools

The tools are grouped by the features of the website. None of them deletes, books or pays for anything.

| Group | Tool | What it does |
| --- | --- | --- |
| Guide | `get_planning_guide` | Returns the plan-trip skill. |
| Trips | `list_trips` | Lists your trips with their links. |
| | `get_trip` | Returns a trip: days with dates, stops with start and end times, stays, flights, expenses, tasks, notes. |
| | `create_trip` | Makes a trip with its days, currency and budget. |
| | `update_trip` | Changes the name, start date, currency or budget. |
| Days | `add_days` | Adds days at the end. |
| | `update_day` | Changes a day label, travel mode, start time, or time display. |
| Places and itinerary | `find_places` | Searches OpenStreetMap for real places and coordinates. |
| | `add_places` | Adds stops to a day (with start time and duration) or to Unscheduled. |
| | `update_place` | Changes place details, notes or opening hours. |
| | `schedule_place` | Moves a stop to a day, a position or Unscheduled, and sets its time. |
| Bookings | `add_stay` | Adds a hotel with check-in and check-out dates and cost. |
| | `add_flight` | Adds a one-way or round-trip flight. |
| Budget | `add_expense` | Adds a known or planned cost. |
| Day tasks and notes | `add_day_tasks` | Adds checklist items to a day. |
| | `add_day_note` | Adds a sticky note to a day. |

Each change loads the trip, applies the change, and saves it with the website's
`save_trip_plan_with_activity` function. So the change shows in the trip activity log,
and a save from someone else at the same time is not lost (the server loads again and retries once).
Places from the agent show as "Imported with AI" and carry your account as their author.

## Not in the MCP server yet

These features stay on the website: delete and reorder by drag, location clusters and
flexible windows, transit route lookups, Today mode, sharing and collaborators, AI import
review, and export.

## Development

- `npm run mcp` starts the server on stdio (`node --import ./mcp/register.ts mcp/stdio.ts`).
  `register.ts` lets Node run the TypeScript sources of the app directly.
- Tests: `npx vitest run mcp/`. `mcp/server.test.ts` plans a 4-day, 3-night Batam trip
  through the MCP client, and `mcp/stdio.test.ts` starts the real stdio server.
- Type check: `tsconfig.mcp.json` is part of `npm run typecheck`.
- Remote server: `mcp/remote.ts` is the HTTP handler (sign-in check, protected resource
  metadata, MCP), `mcp/remoteAuth.ts` checks the tokens, and `mcp/edge.ts` sets it up for
  Supabase. `npm run mcp:edge:build` bundles it with Vite into one file,
  `supabase/functions/trip-planner-mcp/dist/edge.js`, which the function loads.
  `mcp/remote.test.ts` connects a real MCP client to the handler.

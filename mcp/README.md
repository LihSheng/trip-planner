# Trip Planner MCP server

This folder makes the Trip Planner usable by AI agents. An agent connects to this
[Model Context Protocol](https://modelcontextprotocol.io) (MCP) server, plans a trip in chat,
and saves it to your Trip Planner account. You then open the trip link on the website.

Example chat: "Plan a 4-day, 3-night trip to Batam from 15 January 2027."
The agent makes the trip, adds the hotel, the ferry, the stops with times, meals, tasks and costs,
and gives you a link such as `https://lihsheng.github.io/trip-planner/?plan=<trip id>`.

- Protocol: MCP 2026-07-28 (the latest), with the official TypeScript SDK v2
  (`@modelcontextprotocol/server`). Clients that use the 2025 protocol also work.
- Transport: stdio, for local agents such as Claude Code, Claude Desktop and other MCP clients.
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
review, and export. A remote (HTTP) server with OAuth sign-in is a possible next step.

## Development

- `npm run mcp` starts the server on stdio (`node --import ./mcp/register.ts mcp/stdio.ts`).
  `register.ts` lets Node run the TypeScript sources of the app directly.
- Tests: `npx vitest run mcp/`. `mcp/server.test.ts` plans a 4-day, 3-night Batam trip
  through the MCP client, and `mcp/stdio.test.ts` starts the real stdio server.
- Type check: `tsconfig.mcp.json` is part of `npm run typecheck`.

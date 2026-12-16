---
name: plan-trip
description: Plan a complete trip in the Trip Planner (for example "plan a 4-day, 3-night trip to Batam") and save it so that the user can open it on the website. Use it whenever the user asks you to make, fill or change a trip with the trip-planner MCP tools.
---

# Plan a trip with the Trip Planner tools

The user asks in chat, for example "Plan a 4-day, 3-night trip to Batam".
You design the trip, save it with the tools, and give the user the trip link.
The user then opens the link and sees the full plan on the Trip Planner website.

## 1. Get the facts first

You need these facts. Ask the user only for the ones that you cannot guess well.

- Destination, and where they leave from (for Batam, most people leave from Singapore).
- Start date. If the user does not give one, ask. Do not guess a date.
- Length. "4 days, 3 nights" means 4 trip days and 3 hotel nights.
- Travellers, budget and currency, interests, pace (relaxed or busy).

Do not ask more than one or two short questions. If a fact is not important, pick a sensible value and tell the user what you picked.

## 2. Check what exists

1. Call `list_trips`. If the user means a trip that already exists, call `get_trip` and change it. Do not make a copy.
2. If you need it, call `get_planning_guide` to read this guide again.

## 3. Make the trip

Call `create_trip` with:

- `name`: short, for example "Batam 4D3N".
- `startDate`: `YYYY-MM-DD`.
- `days`: the number of trip days (4 for "4 days, 3 nights").
- `dayLabels`: short labels, for example "Arrive and Nagoya", "Islands and seafood".
- `currency`: the currency that the user thinks in. The planner has MYR, TWD, SGD, USD, EUR, JPY, CNY, AUD and GBP. It has no IDR, so for Batam use SGD (or the user's home currency) and convert prices.
- `budget`: only if the user gave one.

Keep the `tripId` and the `dayId` of each day from the result.

## 4. Find real places

Use real places only. Never make up a place or its coordinates.

- Call `find_places` for each place, with `near` set to the city, for example `near: "Batam, Indonesia"`.
- Use the coordinates from the result. If the search fails and you know the place well, you may give the coordinates yourself. Tell the user that you did.
- Use the `suggestedCategory`, or a better one: Landmark, Food, Nature, Culture, Shopping, Relaxation, Airport, Station, Transit. Hotels use `add_stay`, not `add_places`.

## 5. Add the hotel

Call `add_stay` once for each hotel:

- `checkInDate` is the first night, `checkOutDate` is the morning that they leave.
- For 4 days and 3 nights in one hotel: check in on day 1, check out on day 4.
- Add the price in `cost` if you know it.

The hotel stays in the Unscheduled list. The website shows check-in and check-out on the correct days from the stay dates, so do not put the hotel on a day.

## 6. Fill each day

Call `add_places` with all the stops for a day, in visit order, each with its `dayId`.

- Give each stop a `startTime` (`HH:MM`, 24-hour) and a `durationMinutes`. Then the day shows a clear timeline.
- Leave time for travel between stops. Keep stops in one area on the same day.
- Put meals in: lunch near 12:00 to 13:00 and dinner near 18:30 to 19:30 (category Food).
- Day 1 starts with the arrival. The last day ends with the departure.
- Add `notes` with useful facts: what to order, what to book, the best time to go.
- Add opening hours (`opensAt`, `closesAt`) when you know them.

### Getting there

- Flights: call `add_flight`.
- Ferries (Singapore to Batam), trains and buses: there is no ferry booking type. Add the terminal or station as a stop with category `Station` (for example "HarbourFront Ferry Terminal" on day 1 and "Batam Centre Ferry Terminal" on the last day). Put the times and the ferry company in `notes`. Add the ticket price with `add_expense` (category `transport`).

## 7. Add the extras

- `add_day_tasks`: things to do before or during a day, for example "Bring passport", "Buy ferry tickets", "Change money to IDR".
- `add_day_note`: a short tip for the day.
- `add_expense`: known costs, for example ferry tickets or a tour.
- `update_day`: set `travelMode` (public, walk, bike, car, taxi, other). In Batam most visitors use taxi or ride-hailing, so use `taxi`.

## 8. Check and hand over

1. Call `get_trip`. Make sure that each day has stops, times do not overlap, and no stop has an `outsideHours` warning that you can fix.
2. Fix problems with `schedule_place` (move a stop or change its time) or `update_place`.
3. Give the user:
   - The trip `url`. Tell them to open it and sign in with the same account to see the plan.
   - A short summary: one line for each day.
   - What you guessed or could not check, for example prices or opening hours.

## Rules

- Do not delete anything. These tools cannot delete. If the user wants to remove something, tell them to do it on the website.
- Do not book, pay or send anything. The planner only saves the plan.
- If a tool says that the server is not signed in, tell the user to run `npm run mcp:login` in the trip-planner folder.
- If a tool says that someone changed the trip at the same time, call `get_trip` and do the change again.

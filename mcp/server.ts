/**
 * The Trip Planner MCP server. It gives an agent tools to read, make and fill trips,
 * a "plan-trip" skill that tells the agent how to use them, and a "plan_trip" prompt.
 * It uses the official MCP TypeScript SDK v2 (protocol 2026-07-28, with fallback for older clients).
 */
import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { PendingTripActivity } from '../src/domain/tripActivity';
import { describeTripChanges } from '../src/domain/tripActivity';
import { PLACE_CATEGORIES } from '../src/domain/place';
import { formatTripPlainText } from '../src/utils/exportTrip';
import type { PlaceCategory, TripState } from '../src/types';
import { DAY_NOTE_COLORS } from '../src/types';
import type { FindPlaces } from './geocode';
import { TripConflictError, type TripStore } from './store';
import {
  addDayNote,
  addDayTasks,
  addDays,
  addExpense,
  addFlight,
  addPlaces,
  addStay,
  createTripState,
  schedulePlace,
  tripUrl,
  tripView,
  updateDay,
  updatePlace,
  updateTripDetails,
  type Actor,
} from './tripEdits';

export const SERVER_NAME = 'trip-planner';
export const SERVER_VERSION = '1.0.0';
export const DEFAULT_APP_URL = 'https://lihsheng.github.io/trip-planner/';

export const PLANNING_GUIDE = readFileSync(new URL('./skills/plan-trip/SKILL.md', import.meta.url), 'utf8');

/** Anything with `attach(server)`, such as the SkillCatalog from loadSkills. */
export interface AttachableSkills {
  attach(server: McpServer): unknown;
}

export interface TripPlannerServerOptions {
  store: TripStore;
  findPlaces: FindPlaces;
  appUrl?: string;
  skills?: AttachableSkills;
}

const INSTRUCTIONS = `Tools to plan trips in the user's Trip Planner and save them to the user's account.
The user then opens the trip link on the Trip Planner website to see the plan.
Before you plan or change a trip, read the "plan-trip" skill (skill://plan-trip/SKILL.md), or call get_planning_guide if your client does not show skills.
Usual order: list_trips -> create_trip -> find_places -> add_stay -> add_places (one call per day) -> add_day_tasks / add_expense -> get_trip -> give the user the url.
The tools never delete, book or pay for anything.`;

// ---------- Schemas ----------

const currencies = ['MYR', 'TWD', 'SGD', 'USD', 'EUR', 'JPY', 'CNY', 'AUD', 'GBP'] as const;
const travelModes = ['public', 'walk', 'bike', 'car', 'taxi', 'other'] as const;
const expenseCategories = ['food', 'transport', 'ticket', 'shopping', 'accommodation', 'other'] as const;

const tripId = z.string().min(1).describe('Trip id from create_trip or list_trips.');
const dayId = z.string().min(1).describe('Day id from create_trip, add_days or get_trip.');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM, 24-hour.');
const currency = z.enum(currencies);
const money = z.object({ amount: z.number().positive(), currency });
const category = z.enum(PLACE_CATEGORIES as [PlaceCategory, ...PlaceCategory[]]);
const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const duration = z.number().int().min(5).max(24 * 60).describe('Minutes at the stop.');

const flightLeg = z.object({
  airline: z.string().min(1),
  flightNumber: z.string().optional(),
  departureAirport: z.string().min(1).describe('Airport code or name, for example SIN.'),
  departureDate: date,
  departureTime: time,
  arrivalAirport: z.string().min(1),
  arrivalDate: date,
  arrivalTime: time,
});

const newPlace = z.object({
  name: z.string().min(1),
  region: z.string().describe('City or area, for example "Nagoya, Batam".'),
  category: category.describe('Not Accommodation: use add_stay for hotels.'),
  latitude,
  longitude,
  notes: z.string().optional().describe('Useful facts: what to order, what to book, best time to go.'),
  opensAt: time.optional(),
  closesAt: time.optional(),
  dayId: dayId.optional().describe('Put the place at the end of this day. Leave out to put it in Unscheduled.'),
  startTime: time.optional(),
  durationMinutes: duration.optional(),
});

// ---------- Result helpers ----------

type Data = Record<string, unknown>;

function result(summary: string, data: Data) {
  return {
    content: [{ type: 'text' as const, text: `${summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const ADDS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const UPDATES = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export function createTripPlannerServer(options: TripPlannerServerOptions): McpServer {
  const { store, findPlaces, skills } = options;
  const appUrl = options.appUrl ?? DEFAULT_APP_URL;
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION }, { instructions: INSTRUCTIONS });

  /** Loads a trip, applies one change, and saves it with an activity log entry. Tries once more after a conflict. */
  async function editTrip<T extends Data>(id: string, change: (state: TripState, actor: Actor) => { state: TripState; data?: T }): Promise<T & { tripId: string; url: string }> {
    const actor = await store.user();
    for (let attempt = 0; ; attempt += 1) {
      const loaded = await store.load(id);
      const { state, data } = change(loaded.state, actor);
      const events: PendingTripActivity[] = describeTripChanges(loaded.state, state);
      try {
        await store.save(id, state, loaded.revision, events);
        return { ...(data ?? {} as T), tripId: id, url: tripUrl(appUrl, id) };
      } catch (reason) {
        if (!(reason instanceof TripConflictError) || attempt > 0) {
          throw reason instanceof TripConflictError
            ? new Error(`${reason.message} Call get_trip and make the change again.`)
            : reason;
        }
      }
    }
  }

  // ---------- Guide ----------

  server.registerTool('get_planning_guide', {
    title: 'Get the trip planning guide',
    description: 'Returns the "plan-trip" skill: the steps and rules to plan a full trip with these tools. Read it before you plan a trip.',
    annotations: READ_ONLY,
  }, async () => ({ content: [{ type: 'text', text: PLANNING_GUIDE }] }));

  server.registerPrompt('plan_trip', {
    title: 'Plan a trip',
    description: 'Plan a full trip and save it to the Trip Planner, for example a 4-day, 3-night trip to Batam.',
    argsSchema: z.object({
      destination: z.string().describe('Where to go, for example Batam.'),
      days: z.string().optional().describe('Number of trip days, for example 4.'),
      nights: z.string().optional().describe('Number of hotel nights, for example 3.'),
      startDate: z.string().optional().describe('First day, YYYY-MM-DD.'),
      preferences: z.string().optional().describe('Budget, interests, pace, who is going.'),
    }),
  }, ({ destination, days, nights, startDate, preferences }) => {
    const length = [days && `${days}-day`, nights && `${nights}-night`].filter(Boolean).join(', ');
    const text = [
      `Plan a ${length ? `${length} ` : ''}trip to ${destination} and save it in the Trip Planner.`,
      startDate ? `Start date: ${startDate}.` : 'Ask me for the start date if you need it.',
      ...(preferences ? [`My preferences: ${preferences}.`] : []),
      'When the trip is ready, give me the trip link and a one-line summary for each day.',
      '',
      'Follow this guide:',
      '',
      PLANNING_GUIDE,
    ].join('\n');
    return { messages: [{ role: 'user', content: { type: 'text', text } }] };
  });

  // ---------- Trips ----------

  server.registerTool('list_trips', {
    title: 'List trips',
    description: 'Lists the trips that the signed-in user owns or shares, newest first.',
    annotations: READ_ONLY,
  }, async () => {
    const trips = (await store.list()).map((trip) => ({ ...trip, tripId: trip.id, url: tripUrl(appUrl, trip.id) }));
    return result(trips.length ? `${trips.length} trip(s).` : 'The user has no trips yet.', { trips });
  });

  server.registerTool('get_trip', {
    title: 'Get a trip',
    description: 'Returns a trip with its days (dates, stops with start and end times), unscheduled places, stays, flights, expenses, tasks and notes. Use it to find ids and to check the plan.',
    inputSchema: z.object({ tripId }),
    annotations: READ_ONLY,
  }, async ({ tripId: id }) => {
    const { state } = await store.load(id);
    const view = tripView(state, id, appUrl);
    return {
      content: [
        { type: 'text', text: JSON.stringify(view, null, 2) },
        { type: 'text', text: formatTripPlainText(state) },
      ],
      structuredContent: view,
    };
  });

  server.registerTool('create_trip', {
    title: 'Create a trip',
    description: 'Makes a new empty trip with its days. "4 days, 3 nights" means days: 4. Returns the tripId, the trip url and the id and date of each day.',
    inputSchema: z.object({
      name: z.string().min(1).max(120),
      startDate: date.describe('First trip day, YYYY-MM-DD.'),
      days: z.number().int().min(1).max(60),
      dayLabels: z.array(z.string().max(80)).optional().describe('One short label for each day, in order.'),
      currency: currency.optional().describe('Display currency. There is no IDR: use SGD for Batam.'),
      budget: money.optional(),
    }),
    annotations: ADDS,
  }, async (input) => {
    const state = createTripState(input);
    const id = await store.create(state);
    const view = tripView(state, id, appUrl);
    return result(`Made the trip "${state.tripName}". Open it at ${view.url}`, {
      tripId: id,
      url: view.url,
      days: view.days.map(({ dayId: day, date: dayDate, label }) => ({ dayId: day, date: dayDate, label })),
    });
  });

  server.registerTool('update_trip', {
    title: 'Update trip details',
    description: 'Changes the trip name, start date, display currency or budget. Give only what changes. Set budget to null to remove it.',
    inputSchema: z.object({
      tripId,
      name: z.string().min(1).max(120).optional(),
      startDate: date.optional(),
      currency: currency.optional(),
      budget: money.nullable().optional(),
    }),
    annotations: UPDATES,
  }, async ({ tripId: id, ...changes }) => result('Updated the trip details.', await editTrip(id, (state) => ({ state: updateTripDetails(state, changes) }))));

  // ---------- Days ----------

  server.registerTool('add_days', {
    title: 'Add days',
    description: 'Adds days to the end of a trip. Returns the new day ids.',
    inputSchema: z.object({ tripId, labels: z.array(z.string().max(80)).min(1).max(30).describe('One label for each new day.') }),
    annotations: ADDS,
  }, async ({ tripId: id, labels }) => result(`Added ${labels.length} day(s).`, await editTrip(id, (state) => {
    const next = addDays(state, labels);
    return { state: next, data: { dayIds: next.days.slice(state.days.length).map((day) => day.id) } };
  })));

  server.registerTool('update_day', {
    title: 'Update a day',
    description: 'Changes a day label, its travel mode, its start time, or whether it shows stop times.',
    inputSchema: z.object({
      tripId,
      dayId,
      label: z.string().min(1).max(80).optional(),
      travelMode: z.enum(travelModes).optional(),
      startTime: time.optional().describe('When the day starts. Stops without a time follow from it.'),
      timeManagementEnabled: z.boolean().optional().describe('Show the timeline with stop times.'),
    }),
    annotations: UPDATES,
  }, async ({ tripId: id, dayId: day, ...changes }) => result('Updated the day.', await editTrip(id, (state) => ({ state: updateDay(state, day, changes) }))));

  // ---------- Places ----------

  server.registerTool('find_places', {
    title: 'Find places',
    description: 'Searches OpenStreetMap for real places and their coordinates. Use it before add_places and add_stay. Returns name, address, region, latitude, longitude and a suggested category.',
    inputSchema: z.object({
      query: z.string().min(2).describe('Place name, for example "Barelang Bridge".'),
      near: z.string().optional().describe('City and country, for example "Batam, Indonesia".'),
      limit: z.number().int().min(1).max(10).optional(),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async ({ query, near, limit }) => {
    const places = await findPlaces(query, { near, limit });
    return result(places.length ? `Found ${places.length} place(s).` : 'Found no places. Try a shorter or different name.', { places });
  });

  server.registerTool('add_places', {
    title: 'Add places',
    description: 'Adds 1 to 40 places in order. A place with a dayId goes to the end of that day, with its optional startTime and durationMinutes. A place without one goes to Unscheduled. Use add_stay for hotels.',
    inputSchema: z.object({ tripId, places: z.array(newPlace).min(1).max(40) }),
    annotations: ADDS,
  }, async ({ tripId: id, places }) => result(`Added ${places.length} place(s).`, await editTrip(id, (state, actor) => {
    const added = addPlaces(state, places, actor);
    return { state: added.state, data: { placeIds: added.placeIds } };
  })));

  server.registerTool('update_place', {
    title: 'Update a place',
    description: 'Changes the details of a place: name, region, category, coordinates, notes or opening hours. Give only what changes.',
    inputSchema: z.object({
      tripId,
      placeId: z.string().min(1),
      name: z.string().min(1).optional(),
      region: z.string().optional(),
      category: category.optional(),
      latitude: latitude.optional(),
      longitude: longitude.optional(),
      notes: z.string().optional(),
      opensAt: time.optional(),
      closesAt: time.optional(),
    }),
    annotations: UPDATES,
  }, async ({ tripId: id, placeId, ...changes }) => result('Updated the place.', await editTrip(id, (state, actor) => ({ state: updatePlace(state, placeId, changes, actor) }))));

  server.registerTool('schedule_place', {
    title: 'Schedule a place',
    description: 'Moves a place to a day (at a position, 0 is first) or back to Unscheduled (dayId null), and can set its start time and duration on that day.',
    inputSchema: z.object({
      tripId,
      placeId: z.string().min(1),
      dayId: dayId.nullable(),
      position: z.number().int().min(0).optional().describe('Leave out to put the place last.'),
      startTime: time.optional(),
      durationMinutes: duration.optional(),
    }),
    annotations: UPDATES,
  }, async ({ tripId: id, ...input }) => result(input.dayId ? 'Scheduled the place.' : 'Moved the place to Unscheduled.', await editTrip(id, (state) => ({ state: schedulePlace(state, input) }))));

  // ---------- Bookings ----------

  server.registerTool('add_stay', {
    title: 'Add a hotel stay',
    description: 'Adds a hotel (or other stay) with its check-in and check-out dates. For 3 nights from day 1, check out on day 4. The website shows check-in and check-out on those days. This saves the plan only; it books nothing.',
    inputSchema: z.object({
      tripId,
      name: z.string().min(1),
      region: z.string(),
      latitude,
      longitude,
      checkInDate: date,
      checkOutDate: date,
      notes: z.string().optional(),
      cost: money.optional().describe('Total price of the stay, if known.'),
    }),
    annotations: ADDS,
  }, async ({ tripId: id, ...input }) => result(`Added the stay "${input.name}".`, await editTrip(id, (state, actor) => {
    const added = addStay(state, input, actor);
    return { state: added.state, data: { placeId: added.placeId, stayId: added.stayId } };
  })));

  server.registerTool('add_flight', {
    title: 'Add a flight',
    description: 'Adds a one-way or round-trip flight (give return for round trip). For ferries, trains and buses, add the terminal as a Station place instead. This saves the plan only; it books nothing.',
    inputSchema: z.object({ tripId, outbound: flightLeg, return: flightLeg.optional(), totalCost: money.optional() }),
    annotations: ADDS,
  }, async ({ tripId: id, ...input }) => result('Added the flight.', await editTrip(id, (state) => {
    const added = addFlight(state, input);
    return { state: added.state, data: { flightId: added.flightId } };
  })));

  // ---------- Budget and expenses ----------

  server.registerTool('add_expense', {
    title: 'Add an expense',
    description: 'Adds a known or planned cost, for example ferry tickets or a tour. Use update_trip to set the total budget.',
    inputSchema: z.object({
      tripId,
      name: z.string().min(1),
      amount: z.number().positive(),
      currency,
      category: z.enum(expenseCategories),
      dayId: dayId.optional(),
      placeId: z.string().optional(),
      note: z.string().optional(),
      purchaseDate: date.optional(),
    }),
    annotations: ADDS,
  }, async ({ tripId: id, ...input }) => result(`Added the expense "${input.name}".`, await editTrip(id, (state) => {
    const added = addExpense(state, input);
    return { state: added.state, data: { expenseId: added.expenseId } };
  })));

  // ---------- Day tasks and notes ----------

  server.registerTool('add_day_tasks', {
    title: 'Add day tasks',
    description: 'Adds checklist items to a day, for example "Bring passport".',
    inputSchema: z.object({ tripId, dayId, tasks: z.array(z.string().min(1).max(200)).min(1).max(20) }),
    annotations: ADDS,
  }, async ({ tripId: id, dayId: day, tasks }) => result(`Added ${tasks.length} task(s).`, await editTrip(id, (state) => ({ state: addDayTasks(state, day, tasks) }))));

  server.registerTool('add_day_note', {
    title: 'Add a day note',
    description: 'Adds a sticky note to a day, for example a tip or a reminder.',
    inputSchema: z.object({ tripId, dayId, text: z.string().min(1).max(500), color: z.enum(DAY_NOTE_COLORS).optional() }),
    annotations: ADDS,
  }, async ({ tripId: id, dayId: day, text, color }) => result('Added the note.', await editTrip(id, (state) => ({ state: addDayNote(state, day, text, color) }))));

  skills?.attach(server);
  return server;
}

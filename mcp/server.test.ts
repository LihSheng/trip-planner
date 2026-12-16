// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { loadSkills } from '@modelcontextprotocol/server/ext/skills/node';
import { describe, expect, it } from 'vitest';
import { restoreTripState } from '../src/domain/tripRestoration';
import type { FindPlaces, FoundPlace } from './geocode';
import { createTripPlannerServer } from './server';
import { createMemoryStore, TripConflictError, type TripStore } from './store';

const APP_URL = 'https://example.test/trip-planner/';

/** Real Batam places with rounded coordinates, so the test needs no network. */
const KNOWN_PLACES: Record<string, Omit<FoundPlace, 'name' | 'address' | 'osmType'>> = {
  'HarbourFront Ferry Terminal': { region: 'Singapore', latitude: 1.2653, longitude: 103.8205, suggestedCategory: 'Station' },
  'Harbour Bay Ferry Terminal': { region: 'Batam', latitude: 1.1554, longitude: 103.9958, suggestedCategory: 'Station' },
  'Batam Centre Ferry Terminal': { region: 'Batam', latitude: 1.1302, longitude: 104.0534, suggestedCategory: 'Station' },
  'Harris Resort Waterfront': { region: 'Batam', latitude: 1.1722, longitude: 104.0234, suggestedCategory: 'Accommodation' },
  'Nagoya Hill Mall': { region: 'Batam', latitude: 1.1452, longitude: 104.0094, suggestedCategory: 'Shopping' },
  'Great Mosque of Batam': { region: 'Batam', latitude: 1.1271, longitude: 104.0545, suggestedCategory: 'Culture' },
  'Golden Prawn 933': { region: 'Batam', latitude: 1.1588, longitude: 104.0262, suggestedCategory: 'Food' },
  'Barelang Bridge': { region: 'Batam', latitude: 0.9963, longitude: 104.0442, suggestedCategory: 'Landmark' },
  'Melur Beach': { region: 'Galang', latitude: 0.9221, longitude: 104.0856, suggestedCategory: 'Nature' },
  'Ocarina Park': { region: 'Batam', latitude: 1.1427, longitude: 104.0571, suggestedCategory: 'Nature' },
  'Grand Batam Mall': { region: 'Batam', latitude: 1.1365, longitude: 104.0102, suggestedCategory: 'Shopping' },
};

const fakeFindPlaces: FindPlaces = async (query) => Object.entries(KNOWN_PLACES)
  .filter(([name]) => name.toLowerCase().includes(query.toLowerCase()))
  .map(([name, place]) => ({ ...place, name, address: `${name}, ${place.region}`, osmType: 'test' }));

async function connect(store: TripStore = createMemoryStore()) {
  const skills = await loadSkills(fileURLToPath(new URL('./skills', import.meta.url)));
  const planningGuide = await readFile(new URL('./skills/plan-trip/SKILL.md', import.meta.url), 'utf8');
  const server = createTripPlannerServer({ store, findPlaces: fakeFindPlaces, appUrl: APP_URL, skills, planningGuide });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'test-agent', version: '1.0.0' });
  await client.connect(clientTransport);
  return { client, store };
}

type Structured = Record<string, any>;

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Structured> {
  const response = await client.callTool({ name, arguments: args });
  if (response.isError) throw new Error(`${name} failed: ${JSON.stringify(response.content)}`);
  return response.structuredContent as Structured;
}

async function find(client: Client, query: string) {
  const { places } = await call(client, 'find_places', { query, near: 'Batam, Indonesia' });
  const [place] = places as FoundPlace[];
  return { name: place.name, region: place.region, latitude: place.latitude, longitude: place.longitude, category: place.suggestedCategory };
}

describe('Trip Planner MCP server', () => {
  it('tells the agent how to plan a trip', async () => {
    const { client } = await connect();

    expect(client.getInstructions()).toContain('plan-trip');

    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      'get_planning_guide', 'list_trips', 'get_trip', 'create_trip', 'update_trip', 'add_days', 'update_day',
      'find_places', 'add_places', 'update_place', 'schedule_place', 'add_stay', 'add_flight', 'add_expense',
      'add_day_tasks', 'add_day_note',
    ]);
    expect(tools.every((tool) => tool.annotations?.destructiveHint === false)).toBe(true);

    const skills = new SkillsClient(client);
    expect(skills.supported).toBe(true);
    const listing = await skills.list();
    expect(listing.skills.map((skill) => skill.frontmatter.name)).toEqual(['plan-trip']);
    const file = await client.readResource({ uri: 'skill://plan-trip/SKILL.md' });
    expect(JSON.stringify(file.contents)).toContain('add_stay');

    const guide = await client.callTool({ name: 'get_planning_guide', arguments: {} });
    expect(JSON.stringify(guide.content)).toContain('# Plan a trip with the Trip Planner tools');

    const prompt = await client.getPrompt({ name: 'plan_trip', arguments: { destination: 'Batam', days: '4', nights: '3' } });
    expect(JSON.stringify(prompt.messages[0].content)).toContain('Plan a 4-day, 3-night trip to Batam');
  });

  it('plans a 4-day, 3-night Batam trip that the website can open', async () => {
    const store = createMemoryStore({ id: 'user-1', email: 'traveller@example.com' });
    const { client } = await connect(store);

    const created = await call(client, 'create_trip', {
      name: 'Batam 4D3N',
      startDate: '2027-01-15',
      days: 4,
      dayLabels: ['Arrive and Nagoya', 'Barelang and Galang', 'Batam Centre', 'Go home'],
      currency: 'SGD',
      budget: { amount: 800, currency: 'SGD' },
    });
    const { tripId, url } = created;
    const [day1, day2, day3, day4] = (created.days as Array<{ dayId: string; date: string }>).map((day) => day.dayId);
    expect(url).toBe(`${APP_URL}?plan=${tripId}`);
    expect((created.days as Array<{ date: string }>).map((day) => day.date)).toEqual(['2027-01-15', '2027-01-16', '2027-01-17', '2027-01-18']);

    const hotel = await find(client, 'Harris Resort Waterfront');
    await call(client, 'add_stay', {
      tripId, ...hotel, checkInDate: '2027-01-15', checkOutDate: '2027-01-18', cost: { amount: 330, currency: 'SGD' },
    });

    const stop = async (name: string, dayId: string, startTime: string, durationMinutes: number, notes = '') => ({
      ...(await find(client, name)), dayId, startTime, durationMinutes, notes,
    });
    await call(client, 'add_places', { tripId, places: [
      await stop('HarbourFront Ferry Terminal', day1, '08:30', 60, 'Ferry to Harbour Bay. Bring your passport.'),
      await stop('Harbour Bay Ferry Terminal', day1, '10:00', 30),
      await stop('Nagoya Hill Mall', day1, '11:00', 150),
      await stop('Golden Prawn 933', day1, '18:30', 90, 'Seafood dinner. Try the chilli crab.'),
    ] });
    await call(client, 'add_places', { tripId, places: [
      await stop('Barelang Bridge', day2, '09:30', 60),
      await stop('Melur Beach', day2, '11:00', 180),
    ] });
    await call(client, 'add_places', { tripId, places: [
      await stop('Great Mosque of Batam', day3, '10:00', 60),
      await stop('Ocarina Park', day3, '11:30', 120),
      await stop('Grand Batam Mall', day3, '15:00', 120),
    ] });
    await call(client, 'add_places', { tripId, places: [
      await stop('Batam Centre Ferry Terminal', day4, '13:00', 60, 'Ferry back to HarbourFront.'),
    ] });

    await call(client, 'update_day', { tripId, dayId: day2, travelMode: 'taxi' });
    await call(client, 'add_day_tasks', { tripId, dayId: day1, tasks: ['Bring passport', 'Buy return ferry tickets'] });
    await call(client, 'add_day_note', { tripId, dayId: day2, text: 'Bring swimwear and sunscreen.', color: 'mint' });
    await call(client, 'add_expense', { tripId, name: 'Return ferry tickets', amount: 70, currency: 'SGD', category: 'transport', dayId: day1 });

    const trip = await call(client, 'get_trip', { tripId });
    expect(trip.name).toBe('Batam 4D3N');
    expect(trip.endDate).toBe('2027-01-18');
    expect(trip.days.map((day: Structured) => day.stops.length)).toEqual([4, 2, 3, 1]);
    expect(trip.days[0].stops.map((item: Structured) => [item.name, item.start, item.end])).toEqual([
      ['HarbourFront Ferry Terminal', '08:30', '09:30'],
      ['Harbour Bay Ferry Terminal', '10:00', '10:30'],
      ['Nagoya Hill Mall', '11:00', '13:30'],
      ['Golden Prawn 933', '18:30', '20:00'],
    ]);
    expect(trip.days.every((day: Structured) => day.showsTimes)).toBe(true);
    expect(trip.days[1].travelMode).toBe('taxi');
    expect(trip.days[0].tasks).toEqual(['Bring passport', 'Buy return ferry tickets']);
    expect(trip.stays).toEqual([expect.objectContaining({ name: 'Harris Resort Waterfront', checkInDate: '2027-01-15', checkOutDate: '2027-01-18' })]);
    expect(trip.unscheduled.map((place: Structured) => place.name)).toEqual(['Harris Resort Waterfront']);
    expect(trip.expenses).toHaveLength(1);

    // The website restores the saved row the same way, so the trip opens there.
    const saved = store.rows.get(tripId)!;
    const restored = restoreTripState(JSON.parse(JSON.stringify(saved.state)));
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.trip.state.days).toHaveLength(4);
    expect(restored.trip.state.hotelPlaceId).toBe(restored.trip.state.places.find((place) => place.category === 'Accommodation')?.id);
    expect(restored.trip.state.places.every((place) => place.createdById === 'user-1' && place.importedWithAi)).toBe(true);
    expect(saved.revision).toBe(9);

    const { trips } = await call(client, 'list_trips');
    expect(trips).toEqual([expect.objectContaining({ tripId, tripName: 'Batam 4D3N', url })]);
  });

  it('returns errors that the agent can act on', async () => {
    const { client } = await connect();
    const { tripId } = await call(client, 'create_trip', { name: 'Test', startDate: '2027-01-15', days: 1 });

    const hotelAsPlace = await client.callTool({ name: 'add_places', arguments: { tripId, places: [
      { name: 'Harris Resort Waterfront', region: 'Batam', category: 'Accommodation', latitude: 1.17, longitude: 104.02 },
    ] } });
    expect(hotelAsPlace.isError).toBe(true);
    expect(JSON.stringify(hotelAsPlace.content)).toContain('add_stay');

    const unknownDay = await client.callTool({ name: 'add_day_tasks', arguments: { tripId, dayId: 'day-missing', tasks: ['x'] } });
    expect(JSON.stringify(unknownDay.content)).toContain('get_trip');

    const badDate = await client.callTool({ name: 'create_trip', arguments: { name: 'Test', startDate: '15/01/2027', days: 2 } });
    expect(badDate.isError).toBe(true);
  });

  it('loads the trip again and retries once when someone else saved first', async () => {
    const memory = createMemoryStore();
    let conflicts = 1;
    const store: TripStore = {
      ...memory,
      save: async (...args) => {
        if (conflicts-- > 0) throw new TripConflictError();
        return memory.save(...args);
      },
    };
    const { client } = await connect(store);
    const { tripId, days } = await call(client, 'create_trip', { name: 'Test', startDate: '2027-01-15', days: 1 });
    await call(client, 'add_day_note', { tripId, dayId: days[0].dayId, text: 'Saved after one retry.' });
    expect(memory.rows.get(tripId)?.state.dayNotes?.map((note) => note.text)).toEqual(['Saved after one retry.']);
  });
});

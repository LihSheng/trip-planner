// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { categoryFor, createNominatimFinder } from './geocode';

describe('find_places search', () => {
  it('maps OpenStreetMap types to trip categories', () => {
    expect(categoryFor('amenity', 'ferry_terminal')).toBe('Station');
    expect(categoryFor('amenity', 'restaurant')).toBe('Food');
    expect(categoryFor('tourism', 'hotel')).toBe('Accommodation');
    expect(categoryFor('natural', 'beach')).toBe('Nature');
    expect(categoryFor('man_made', 'bridge')).toBe('Landmark');
  });

  it('asks Nominatim and returns places with coordinates', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify([{
      name: 'Barelang Bridge',
      display_name: 'Barelang Bridge, Batam, Riau Islands, Indonesia',
      lat: '0.9963',
      lon: '104.0442',
      category: 'man_made',
      type: 'bridge',
      address: { city: 'Batam', country: 'Indonesia' },
    }])));
    const find = createNominatimFinder({ baseUrl: 'https://geo.example', fetchImpl, minIntervalMs: 0 });

    expect(await find('Barelang Bridge', { near: 'Batam, Indonesia', limit: 3 })).toEqual([{
      name: 'Barelang Bridge',
      address: 'Barelang Bridge, Batam, Riau Islands, Indonesia',
      region: 'Batam',
      latitude: 0.9963,
      longitude: 104.0442,
      suggestedCategory: 'Landmark',
      osmType: 'man_made:bridge',
    }]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://geo.example/search?q=Barelang+Bridge%2C+Batam%2C+Indonesia&format=jsonv2&addressdetails=1&limit=3');
    expect(init.headers).toMatchObject({ 'User-Agent': 'trip-planner-mcp' });
  });

  it('tells the agent what to do when the search fails', async () => {
    const find = createNominatimFinder({ fetchImpl: async () => new Response('', { status: 429 }), minIntervalMs: 0 });
    await expect(find('Batam')).rejects.toThrow(/Give the coordinates yourself/);
  });
});

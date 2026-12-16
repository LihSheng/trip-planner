/**
 * Finds places and their coordinates with OpenStreetMap Nominatim, so that an agent
 * does not have to guess latitude and longitude. Nominatim allows about one request
 * each second, so this module waits between requests.
 */
import type { PlaceCategory } from '../src/types';

export interface FoundPlace {
  name: string;
  address: string;
  region: string;
  latitude: number;
  longitude: number;
  suggestedCategory: PlaceCategory;
  osmType: string;
}

export type FindPlaces = (query: string, options?: { near?: string; limit?: number }) => Promise<FoundPlace[]>;

interface NominatimResult {
  name?: string;
  display_name: string;
  lat: string;
  lon: string;
  category?: string;
  type?: string;
  address?: Record<string, string>;
}

const MIN_INTERVAL_MS = 1100;

/** Maps an OpenStreetMap category and type to a trip planner category. */
export function categoryFor(category = '', type = ''): PlaceCategory {
  if (category === 'aeroway' || type === 'aerodrome') return 'Airport';
  if (type === 'ferry_terminal' || type === 'station' || category === 'railway') return 'Station';
  if (category === 'public_transport' || type === 'bus_station') return 'Transit';
  if (category === 'tourism' && ['hotel', 'hostel', 'guest_house', 'motel', 'apartment', 'resort'].includes(type)) return 'Accommodation';
  if (category === 'amenity' && ['restaurant', 'cafe', 'fast_food', 'food_court', 'bar', 'pub'].includes(type)) return 'Food';
  if (category === 'shop' || type === 'marketplace' || type === 'mall') return 'Shopping';
  if (category === 'leisure' && ['spa', 'beach_resort', 'water_park'].includes(type)) return 'Relaxation';
  if (category === 'natural' || category === 'leisure' || type === 'beach' || type === 'park') return 'Nature';
  if (type === 'museum' || type === 'gallery' || category === 'historic' || type === 'place_of_worship') return 'Culture';
  return 'Landmark';
}

function regionOf(address: Record<string, string> = {}): string {
  return address.city ?? address.town ?? address.county ?? address.state ?? address.village ?? address.country ?? '';
}

export function createNominatimFinder(options: {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  minIntervalMs?: number;
} = {}): FindPlaces {
  const baseUrl = options.baseUrl ?? process.env.TRIP_PLANNER_NOMINATIM_URL ?? 'https://nominatim.openstreetmap.org';
  const fetchImpl = options.fetchImpl ?? fetch;
  const minIntervalMs = options.minIntervalMs ?? MIN_INTERVAL_MS;
  let queue: Promise<unknown> = Promise.resolve();
  let lastRequestAt = 0;

  const request = async (query: string, limit: number): Promise<FoundPlace[]> => {
    const wait = lastRequestAt + minIntervalMs - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastRequestAt = Date.now();
    const params = new URLSearchParams({ q: query, format: 'jsonv2', addressdetails: '1', limit: String(limit) });
    const response = await fetchImpl(`${baseUrl}/search?${params.toString()}`, {
      headers: { 'User-Agent': 'trip-planner-mcp', Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`The place search failed (${response.status}). Give the coordinates yourself if you know them well.`);
    const results = await response.json() as NominatimResult[];
    return results.map((result) => ({
      name: result.name || result.display_name.split(',')[0].trim(),
      address: result.display_name,
      region: regionOf(result.address),
      latitude: Number(result.lat),
      longitude: Number(result.lon),
      suggestedCategory: categoryFor(result.category, result.type),
      osmType: [result.category, result.type].filter(Boolean).join(':'),
    }));
  };

  return (query, { near, limit = 5 } = {}) => {
    const text = near ? `${query}, ${near}` : query;
    const result = queue.then(() => request(text, limit));
    queue = result.catch(() => undefined);
    return result;
  };
}

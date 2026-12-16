/**
 * Where the MCP server reads and saves trips. The Supabase store uses the same
 * tables, row security and save function as the website, so an agent can only
 * see and change the trips that its signed-in user can.
 */
import type { TripState } from '../src/types';
import type { PendingTripActivity } from '../src/domain/tripActivity';
import { isTripState, normalizeTripState } from '../src/domain/tripRestoration';
import {
  createTripPlan,
  listTripPlans,
  loadTripStateWithRevision,
  saveTripState,
  type TripPlanSummary,
} from '../src/lib/tripRepository';
import type { StoredSession } from './auth';

export type { TripPlanSummary };

export interface LoadedTrip {
  state: TripState;
  revision: number;
}

export interface TripStore {
  /** The signed-in user. Places that the agent adds carry this user as their author. */
  user(): Promise<{ id: string; email?: string }>;
  list(): Promise<TripPlanSummary[]>;
  load(tripId: string): Promise<LoadedTrip>;
  create(state: TripState): Promise<string>;
  /** Saves only when the trip is still at `expectedRevision`. Else it throws a TripConflictError. */
  save(tripId: string, state: TripState, expectedRevision: number, events: PendingTripActivity[]): Promise<number>;
}

export class TripConflictError extends Error {
  constructor() {
    super('Someone changed this trip at the same time.');
  }
}

export class TripNotFoundError extends Error {
  constructor(tripId: string) {
    super(`No trip has the id "${tripId}", or this user cannot open it. Call list_trips to see the trips.`);
  }
}

function restore(tripId: string, value: unknown): TripState {
  if (!isTripState(value)) throw new Error(`The trip "${tripId}" has a data format that this server cannot read.`);
  return normalizeTripState(value);
}

/** The part of a sign-in that the store needs: the access token and who it belongs to. */
export type StoreSession = Pick<StoredSession, 'accessToken' | 'user'>;

export function createSupabaseStore(session: () => Promise<StoreSession>): TripStore {
  return {
    user: async () => (await session()).user,
    list: async () => {
      const { accessToken, user } = await session();
      return listTripPlans(accessToken, user.id);
    },
    load: async (tripId) => {
      const loaded = await loadTripStateWithRevision((await session()).accessToken, tripId);
      if (!loaded) throw new TripNotFoundError(tripId);
      return { state: restore(tripId, loaded.state), revision: loaded.revision };
    },
    create: async (state) => {
      const { accessToken, user } = await session();
      return createTripPlan(accessToken, user.id, state);
    },
    save: async (tripId, state, expectedRevision, events) => {
      try {
        return await saveTripState((await session()).accessToken, tripId, state, expectedRevision, events);
      } catch (reason) {
        if (reason instanceof Error && reason.message.includes('TRIP_CONFLICT')) throw new TripConflictError();
        throw reason;
      }
    },
  };
}

/** A store in memory, for tests and for trying the tools without an account. */
export function createMemoryStore(user = { id: 'local-user', email: 'local@example.com' }): TripStore & { rows: Map<string, LoadedTrip & { updatedAt: string }> } {
  const rows = new Map<string, LoadedTrip & { updatedAt: string }>();
  const copy = (state: TripState) => structuredClone(normalizeTripState(state));
  return {
    rows,
    user: async () => user,
    list: async () => [...rows.entries()]
      .sort(([, a], [, b]) => b.updatedAt.localeCompare(a.updatedAt))
      .map(([id, row]) => ({ id, ownerId: user.id, tripName: row.state.tripName, startDate: row.state.startDate, updatedAt: row.updatedAt, isOwner: true })),
    load: async (tripId) => {
      const row = rows.get(tripId);
      if (!row) throw new TripNotFoundError(tripId);
      return { state: structuredClone(row.state), revision: row.revision };
    },
    create: async (state) => {
      const id = crypto.randomUUID();
      rows.set(id, { state: copy(state), revision: 0, updatedAt: new Date().toISOString() });
      return id;
    },
    save: async (tripId, state, expectedRevision) => {
      const row = rows.get(tripId);
      if (!row) throw new TripNotFoundError(tripId);
      if (row.revision !== expectedRevision) throw new TripConflictError();
      const revision = row.revision + 1;
      rows.set(tripId, { state: copy(state), revision, updatedAt: new Date().toISOString() });
      return revision;
    },
  };
}

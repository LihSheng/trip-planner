/**
 * Pure trip changes for the MCP tools. Each function takes a TripState and returns a new one.
 * They copy the rules of the app's own editors (src/hooks/useTripState.ts and the modals),
 * so a trip that an agent builds looks the same as one that a person builds in the website.
 */
import type {
  CurrencyCode,
  DayNote,
  DayNoteColor,
  DayTask,
  ExpenseCategory,
  FlightBooking,
  FlightLeg,
  Money,
  Place,
  PlaceCategory,
  StayBooking,
  TravelMode,
  TripDay,
  TripExpense,
  TripState,
} from '../src/types';
import { normalizeTripState } from '../src/domain/tripRestoration';
import { projectDay } from '../src/utils/dayProjection';
import { tripDayDate } from '../src/utils/date';
import { movePlace } from '../src/utils/itinerary';
import { toTime } from '../src/utils/schedule';

export interface Actor {
  id: string;
  email?: string;
}

/** A thrown TripEditError becomes a tool error that the agent can read and correct. */
export class TripEditError extends Error {}

const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

function dayOrThrow(state: TripState, dayId: string): TripDay {
  const day = state.days.find((item) => item.id === dayId);
  if (!day) throw new TripEditError(`No day has the id "${dayId}". Call get_trip to see the day ids.`);
  return day;
}

function placeOrThrow(state: TripState, placeId: string): Place {
  const place = state.places.find((item) => item.id === placeId);
  if (!place) throw new TripEditError(`No place has the id "${placeId}". Call get_trip to see the place ids.`);
  return place;
}

function checkDateOrder(from: string, to: string, what: string) {
  if (to < from) throw new TripEditError(`${what}: the end date ${to} is before the start date ${from}.`);
}

function newDay(label: string): TripDay {
  return { id: `day-${uuid()}`, label, placeIds: [], travelMode: 'public', stopSchedules: {}, timeManagementEnabled: false };
}

function withSchedule(day: TripDay, placeId: string, startTime?: string, durationMinutes?: number): TripDay {
  if (!startTime && !durationMinutes) return day;
  const current = day.stopSchedules?.[placeId] ?? {};
  return {
    ...day,
    stopSchedules: {
      ...day.stopSchedules,
      [placeId]: { ...current, ...(startTime ? { startTime } : {}), ...(durationMinutes ? { durationMinutes } : {}) },
    },
    // The day shows stop times only when time management is on.
    timeManagementEnabled: startTime ? true : day.timeManagementEnabled,
  };
}

function mapDay(state: TripState, dayId: string, change: (day: TripDay) => TripDay): TripState {
  dayOrThrow(state, dayId);
  return { ...state, days: state.days.map((day) => (day.id === dayId ? change(day) : day)) };
}

// ---------- Trips ----------

export interface NewTripInput {
  name: string;
  startDate: string;
  days: number;
  dayLabels?: string[];
  currency?: CurrencyCode;
  budget?: Money;
}

export function createTripState(input: NewTripInput): TripState {
  const days = Array.from({ length: input.days }, (_, index) => newDay(input.dayLabels?.[index]?.trim() || `Day ${index + 1}`));
  return normalizeTripState({
    version: 1,
    tripName: input.name.trim(),
    startDate: input.startDate,
    places: [],
    unscheduledIds: [],
    visitedPlaceIds: [],
    days,
    displayCurrency: input.currency ?? 'MYR',
    budget: input.budget,
  });
}

export interface TripDetailsInput {
  name?: string;
  startDate?: string;
  currency?: CurrencyCode;
  budget?: Money | null;
}

export function updateTripDetails(state: TripState, input: TripDetailsInput): TripState {
  return {
    ...state,
    tripName: input.name?.trim() || state.tripName,
    startDate: input.startDate ?? state.startDate,
    displayCurrency: input.currency ?? state.displayCurrency,
    budget: input.budget === null ? undefined : input.budget ?? state.budget,
  };
}

// ---------- Days ----------

export function addDays(state: TripState, labels: string[]): TripState {
  const added = labels.map((label, index) => newDay(label.trim() || `Day ${state.days.length + index + 1}`));
  return { ...state, days: [...state.days, ...added] };
}

export interface DayChanges {
  label?: string;
  travelMode?: TravelMode;
  startTime?: string;
  timeManagementEnabled?: boolean;
}

export function updateDay(state: TripState, dayId: string, changes: DayChanges): TripState {
  return mapDay(state, dayId, (day) => ({
    ...day,
    label: changes.label?.trim() || day.label,
    travelMode: changes.travelMode ?? day.travelMode,
    startTime: changes.startTime ?? day.startTime,
    timeManagementEnabled: changes.timeManagementEnabled ?? (changes.startTime ? true : day.timeManagementEnabled),
  }));
}

// ---------- Places ----------

export interface NewPlaceInput {
  name: string;
  region: string;
  category: PlaceCategory;
  latitude: number;
  longitude: number;
  notes?: string;
  opensAt?: string;
  closesAt?: string;
  dayId?: string;
  startTime?: string;
  durationMinutes?: number;
}

function buildPlace(input: Omit<NewPlaceInput, 'dayId' | 'startTime' | 'durationMinutes'>, actor: Actor, idPrefix = 'place'): Place {
  return {
    id: `${idPrefix}-${uuid()}`,
    name: input.name.trim(),
    region: input.region.trim(),
    category: input.category,
    latitude: input.latitude,
    longitude: input.longitude,
    notes: input.notes?.trim() ?? '',
    openingHours: input.opensAt && input.closesAt ? { opensAt: input.opensAt, closesAt: input.closesAt } : undefined,
    createdById: actor.id,
    createdByEmail: actor.email,
    createdAt: now(),
    importedWithAi: true,
  };
}

/** Adds places in the given order. A place with a dayId goes to the end of that day, else to Unscheduled. */
export function addPlaces(state: TripState, inputs: NewPlaceInput[], actor: Actor): { state: TripState; placeIds: string[] } {
  let next = state;
  const placeIds: string[] = [];
  for (const input of inputs) {
    if (input.category === 'Accommodation') {
      throw new TripEditError(`"${input.name}" is a hotel or other stay. Use add_stay for it, so that the trip gets its check-in and check-out dates.`);
    }
    if (input.dayId) dayOrThrow(next, input.dayId);
    const place = buildPlace(input, actor);
    placeIds.push(place.id);
    next = {
      ...next,
      places: [...next.places, place],
      unscheduledIds: input.dayId ? next.unscheduledIds : [...next.unscheduledIds, place.id],
      days: input.dayId
        ? next.days.map((day) => (day.id === input.dayId
          ? withSchedule({ ...day, placeIds: [...day.placeIds, place.id] }, place.id, input.startTime, input.durationMinutes)
          : day))
        : next.days,
    };
  }
  return { state: next, placeIds };
}

export interface PlaceChanges {
  name?: string;
  region?: string;
  category?: PlaceCategory;
  latitude?: number;
  longitude?: number;
  notes?: string;
  opensAt?: string;
  closesAt?: string;
}

export function updatePlace(state: TripState, placeId: string, changes: PlaceChanges, actor: Actor): TripState {
  const place = placeOrThrow(state, placeId);
  if ((changes.category === 'Accommodation') !== (place.category === 'Accommodation') && changes.category) {
    throw new TripEditError('A place cannot change to or from Accommodation. Use add_stay for a hotel.');
  }
  const opensAt = changes.opensAt ?? place.openingHours?.opensAt;
  const closesAt = changes.closesAt ?? place.openingHours?.closesAt;
  const updated: Place = {
    ...place,
    name: changes.name?.trim() || place.name,
    region: changes.region?.trim() ?? place.region,
    category: changes.category ?? place.category,
    latitude: changes.latitude ?? place.latitude,
    longitude: changes.longitude ?? place.longitude,
    notes: changes.notes?.trim() ?? place.notes,
    openingHours: opensAt && closesAt ? { opensAt, closesAt } : place.openingHours,
    updatedById: actor.id,
    updatedByEmail: actor.email,
    updatedAt: now(),
  };
  return { ...state, places: state.places.map((item) => (item.id === placeId ? updated : item)) };
}

export interface ScheduleInput {
  placeId: string;
  /** A day id, or null to move the place back to Unscheduled. */
  dayId: string | null;
  /** 0-based position in the day. Leave out to put the place last. */
  position?: number;
  startTime?: string;
  durationMinutes?: number;
}

export function schedulePlace(state: TripState, input: ScheduleInput): TripState {
  const place = placeOrThrow(state, input.placeId);
  if (place.category === 'Accommodation') {
    throw new TripEditError('Hotels stay in Unscheduled. The website shows check-in and check-out on the right days from the stay dates.');
  }
  const destination = input.dayId ?? 'unscheduled';
  const items = input.dayId ? dayOrThrow(state, input.dayId).placeIds : state.unscheduledIds;
  const alreadyThere = items.includes(input.placeId);
  const position = input.position ?? (alreadyThere ? items.length - 1 : items.length);
  const moved = movePlace(state, input.placeId, destination, position);
  return input.dayId ? mapDay(moved, input.dayId, (day) => withSchedule(day, input.placeId, input.startTime, input.durationMinutes)) : moved;
}

// ---------- Bookings ----------

export interface StayInput {
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  checkInDate: string;
  checkOutDate: string;
  notes?: string;
  cost?: Money;
}

/** Adds a hotel the way the place form does: an Accommodation place with its stay and a matching booking. */
export function addStay(state: TripState, input: StayInput, actor: Actor): { state: TripState; placeId: string; stayId: string } {
  checkDateOrder(input.checkInDate, input.checkOutDate, 'Stay');
  const place: Place = {
    ...buildPlace({ ...input, category: 'Accommodation' }, actor),
    stay: { checkInDate: input.checkInDate, checkOutDate: input.checkOutDate },
  };
  const booking: StayBooking = {
    id: `stay-${uuid()}`,
    placeId: place.id,
    checkInDate: input.checkInDate,
    checkOutDate: input.checkOutDate,
    cost: input.cost,
  };
  return {
    state: {
      ...state,
      places: [...state.places, place],
      unscheduledIds: [...state.unscheduledIds, place.id],
      hotelPlaceId: place.id,
      stayBookings: [...(state.stayBookings ?? []), booking],
    },
    placeId: place.id,
    stayId: booking.id,
  };
}

export interface FlightInput {
  outbound: FlightLeg;
  return?: FlightLeg;
  totalCost?: Money;
}

export function addFlight(state: TripState, input: FlightInput): { state: TripState; flightId: string } {
  checkDateOrder(input.outbound.departureDate, input.outbound.arrivalDate, 'Outbound flight');
  if (input.return) checkDateOrder(input.return.departureDate, input.return.arrivalDate, 'Return flight');
  const booking: FlightBooking = {
    id: `flight-${uuid()}`,
    tripType: input.return ? 'round-trip' : 'one-way',
    outbound: input.outbound,
    return: input.return,
    totalCost: input.totalCost,
  };
  return { state: { ...state, flightBookings: [...(state.flightBookings ?? []), booking] }, flightId: booking.id };
}

// ---------- Budget and expenses ----------

export interface ExpenseInput {
  name: string;
  amount: number;
  currency: CurrencyCode;
  category: ExpenseCategory;
  dayId?: string;
  placeId?: string;
  note?: string;
  purchaseDate?: string;
}

export function addExpense(state: TripState, input: ExpenseInput): { state: TripState; expenseId: string } {
  if (input.dayId) dayOrThrow(state, input.dayId);
  if (input.placeId) placeOrThrow(state, input.placeId);
  const expense: TripExpense = {
    id: `expense-${uuid()}`,
    name: input.name.trim(),
    amount: input.amount,
    currency: input.currency,
    category: input.category,
    dayId: input.dayId,
    placeId: input.placeId,
    note: input.note?.trim() || undefined,
    purchaseDate: input.purchaseDate,
    createdAt: now(),
  };
  return { state: { ...state, expenses: [...(state.expenses ?? []), expense] }, expenseId: expense.id };
}

// ---------- Day tasks and notes ----------

export function addDayTasks(state: TripState, dayId: string, texts: string[]): TripState {
  dayOrThrow(state, dayId);
  const existing = (state.dayTasks ?? []).filter((task) => task.dayId === dayId).length;
  const tasks: DayTask[] = texts
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text, index) => ({ id: `task-${uuid()}`, dayId, text, completed: false, sortOrder: existing + index }));
  return { ...state, dayTasks: [...(state.dayTasks ?? []), ...tasks] };
}

export function addDayNote(state: TripState, dayId: string, text: string, color: DayNoteColor = 'yellow'): TripState {
  dayOrThrow(state, dayId);
  const timestamp = now();
  const note: DayNote = { id: `note-${uuid()}`, dayId, text: text.trim(), color, createdAt: timestamp, updatedAt: timestamp };
  return { ...state, dayNotes: [...(state.dayNotes ?? []), note] };
}

// ---------- Read model ----------

export function tripUrl(appUrl: string, tripId: string): string {
  const url = new URL(appUrl);
  url.searchParams.set('plan', tripId);
  return url.toString();
}

/** A compact view of a trip for an agent: ids, dates, stops with times, bookings. */
export function tripView(state: TripState, tripId: string, appUrl: string) {
  const placesById = new Map(state.places.map((place) => [place.id, place]));
  const clusters = state.locationClusters ?? [];
  const brief = (place: Place) => ({
    placeId: place.id,
    name: place.name,
    category: place.category,
    region: place.region,
    ...(place.notes ? { notes: place.notes } : {}),
  });
  return {
    tripId,
    url: tripUrl(appUrl, tripId),
    name: state.tripName,
    startDate: state.startDate,
    endDate: tripDayDate(state.startDate, Math.max(0, state.days.length - 1)),
    currency: state.displayCurrency ?? 'MYR',
    budget: state.budget ?? null,
    days: state.days.map((day, index) => ({
      dayId: day.id,
      date: tripDayDate(state.startDate, index),
      label: day.label,
      travelMode: day.travelMode ?? 'public',
      showsTimes: day.timeManagementEnabled ?? false,
      stops: projectDay(day, state.places, clusters).stops.map(({ place, timing, warnings }) => ({
        ...brief(place),
        start: toTime(timing.start),
        end: toTime(timing.end),
        timeSource: timing.source,
        ...(warnings.length ? { warnings: warnings.map((warning) => warning.kind) } : {}),
      })),
      tasks: (state.dayTasks ?? []).filter((task) => task.dayId === day.id).map((task) => task.text),
      notes: (state.dayNotes ?? []).filter((note) => note.dayId === day.id).map((note) => note.text),
    })),
    unscheduled: state.unscheduledIds.flatMap((id) => {
      const place = placesById.get(id);
      return place ? [brief(place)] : [];
    }),
    stays: (state.stayBookings ?? []).map((stay) => ({
      stayId: stay.id,
      placeId: stay.placeId,
      name: placesById.get(stay.placeId)?.name ?? '',
      checkInDate: stay.checkInDate,
      checkOutDate: stay.checkOutDate,
      cost: stay.cost ?? null,
    })),
    flights: (state.flightBookings ?? []).map((flight) => ({
      flightId: flight.id,
      tripType: flight.tripType,
      outbound: flight.outbound,
      return: flight.return ?? null,
      totalCost: flight.totalCost ?? null,
    })),
    expenses: (state.expenses ?? []).map((expense) => ({
      expenseId: expense.id,
      name: expense.name ?? '',
      amount: expense.amount,
      currency: expense.currency,
      category: expense.category,
      dayId: expense.dayId ?? null,
    })),
  };
}

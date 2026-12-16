// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { addFlight, addPlaces, addStay, createTripState, schedulePlace, TripEditError, updateDay, updatePlace } from './tripEdits';

const actor = { id: 'user-1', email: 'traveller@example.com' };
const place = { name: 'Barelang Bridge', region: 'Batam', category: 'Landmark' as const, latitude: 1, longitude: 104 };

function tripWithPlaces() {
  const state = createTripState({ name: 'Batam', startDate: '2027-01-15', days: 2 });
  const [day1, day2] = state.days.map((day) => day.id);
  const added = addPlaces(state, [{ ...place, dayId: day1 }, { ...place, name: 'Melur Beach', category: 'Nature' }], actor);
  return { state: added.state, day1, day2, bridge: added.placeIds[0], beach: added.placeIds[1] };
}

describe('MCP trip edits', () => {
  it('makes days the same way as the website', () => {
    const state = createTripState({ name: ' Batam ', startDate: '2027-01-15', days: 3, dayLabels: ['Arrive'], currency: 'SGD' });
    expect(state.tripName).toBe('Batam');
    expect(state.days.map((day) => day.label)).toEqual(['Arrive', 'Day 2', 'Day 3']);
    expect(state.days.every((day) => day.travelMode === 'public' && day.timeManagementEnabled === false)).toBe(true);
    expect(state.displayCurrency).toBe('SGD');
  });

  it('adds scheduled and unscheduled places with their author', () => {
    const { state, day1, bridge, beach } = tripWithPlaces();
    expect(state.days.find((day) => day.id === day1)?.placeIds).toEqual([bridge]);
    expect(state.unscheduledIds).toEqual([beach]);
    expect(state.places[0]).toMatchObject({ createdById: 'user-1', createdByEmail: 'traveller@example.com', importedWithAi: true });
  });

  it('moves a place to a day with a time, and back to Unscheduled', () => {
    const { state, day1, day2, bridge, beach } = tripWithPlaces();
    const scheduled = schedulePlace(state, { placeId: beach, dayId: day1, position: 0, startTime: '09:00', durationMinutes: 90 });
    const day = scheduled.days.find((item) => item.id === day1)!;
    expect(day.placeIds).toEqual([beach, bridge]);
    expect(day.stopSchedules?.[beach]).toEqual({ startTime: '09:00', durationMinutes: 90 });
    expect(day.timeManagementEnabled).toBe(true);
    expect(scheduled.unscheduledIds).toEqual([]);

    const moved = schedulePlace(scheduled, { placeId: bridge, dayId: day2 });
    expect(moved.days.map((item) => item.placeIds)).toEqual([[beach], [bridge]]);
    expect(schedulePlace(moved, { placeId: bridge, dayId: null }).unscheduledIds).toEqual([bridge]);
  });

  it('keeps hotels out of days and checks dates', () => {
    const { state, day1 } = tripWithPlaces();
    const { state: withHotel, placeId } = addStay(state, { ...place, name: 'Harris', checkInDate: '2027-01-15', checkOutDate: '2027-01-16' }, actor);
    expect(withHotel.hotelPlaceId).toBe(placeId);
    expect(withHotel.stayBookings).toEqual([expect.objectContaining({ placeId, checkInDate: '2027-01-15', checkOutDate: '2027-01-16' })]);
    expect(() => schedulePlace(withHotel, { placeId, dayId: day1 })).toThrow(TripEditError);
    expect(() => addPlaces(state, [{ ...place, category: 'Accommodation' }], actor)).toThrow(/add_stay/);
    expect(() => addStay(state, { ...place, checkInDate: '2027-01-16', checkOutDate: '2027-01-15' }, actor)).toThrow(/before/);
  });

  it('updates places, days and flights', () => {
    const { state, day1, bridge } = tripWithPlaces();
    const updated = updatePlace(state, bridge, { notes: 'Best at sunset.', opensAt: '00:00', closesAt: '23:59' }, actor);
    expect(updated.places[0]).toMatchObject({ notes: 'Best at sunset.', openingHours: { opensAt: '00:00', closesAt: '23:59' }, updatedById: 'user-1' });
    expect(() => updatePlace(state, bridge, { category: 'Accommodation' }, actor)).toThrow(TripEditError);
    expect(() => updatePlace(state, 'missing', {}, actor)).toThrow(/get_trip/);

    const day = updateDay(state, day1, { startTime: '08:00', travelMode: 'taxi' }).days[0];
    expect(day).toMatchObject({ startTime: '08:00', travelMode: 'taxi', timeManagementEnabled: true });

    const leg = { airline: 'Scoot', departureAirport: 'SIN', departureDate: '2027-01-15', departureTime: '08:00', arrivalAirport: 'TPE', arrivalDate: '2027-01-15', arrivalTime: '12:40' };
    const { state: withFlight } = addFlight(state, { outbound: leg, return: { ...leg, departureAirport: 'TPE', arrivalAirport: 'SIN' } });
    expect(withFlight.flightBookings?.[0].tripType).toBe('round-trip');
  });
});

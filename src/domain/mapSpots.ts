import type { Pin } from '../types/pin';
import type { StoredPing } from './dayPings';
import type { PlaceKind } from './placeKinds';
import { poiStickerUrl } from './poiAppearance';
import { samePlace, visitPlaceId } from './visitedPlaces';

/** A ping whose place's kind is unknown (or has no sticker) shows as a building, as a pin does. */
export const UNKNOWN_KIND: PlaceKind = 'building';

/**
 * One of my places on the main map: every ping of it and its pin as one, with
 * one name and each different sticker once. Shaped as its newest ping (or,
 * never pinged, as a ping made from its pin).
 */
export interface MapSpot extends StoredPing {
  kinds: PlaceKind[];
}

/** Every sticker a ping was taken with, the first one first. */
export const pingKinds = (ping: StoredPing): PlaceKind[] => [...(ping.kind ? [ping.kind] : []), ...(ping.moreKinds ?? [])];

/**
 * My pings and pins as places: the same name within 50m (or the pin it was
 * pinged from) is one place — its stickers side by side, the same one once —
 * and another name is another place, however near. `shown`: the pins the rail's
 * filter leaves on the map; a place whose pin is filtered out goes with it.
 */
export function mapSpots(pings: readonly StoredPing[], pins: readonly Pin[], shown: ReadonlySet<string>): MapSpot[] {
  interface Place { pin?: Pin; name: string; center: [number, number]; pings: StoredPing[] }
  const places: Place[] = [];
  const byName = new Map<string, Place[]>();
  const byPin = new Map<string, Place>();
  const add = (place: Place) => {
    places.push(place);
    byName.set(place.name, [...(byName.get(place.name) ?? []), place]);
    return place;
  };
  const near = (at: { name: string; center: [number, number] }) => (byName.get(at.name) ?? []).find((p) => samePlace(p, at));
  const extra = new Map<Place, PlaceKind[]>();
  // Pins first: they say the place's name (it may have been renamed) and where it stands.
  // (One on show before a filtered one, so a place pinned twice isn't lost with the other.)
  for (const pin of [...pins].sort((a, b) => Number(shown.has(b.id)) - Number(shown.has(a.id)))) {
    const place = near(pin.place) ?? add({ pin, name: pin.place.name, center: pin.place.center, pings: [] });
    byPin.set(pin.id, place);
    byPin.set(pin.place.id, place);
    if (pin.place.kind) extra.set(place, [...(extra.get(place) ?? []), pin.place.kind]);
  }
  // Oldest first, so a place without a pin stands where it was first pinged.
  for (const ping of [...pings].sort((a, b) => a.at.localeCompare(b.at))) {
    const place = (ping.pinId ? byPin.get(ping.pinId) : undefined) ?? byPin.get(visitPlaceId(ping.id)) ?? near(ping) ??
      add({ name: ping.name, center: ping.center, pings: [] });
    place.pings.push(ping);
  }
  return places.filter((p) => !p.pin || shown.has(p.pin.id)).map((place): MapSpot => {
    const { pin } = place;
    const kinds = [...new Set([...place.pings.flatMap(pingKinds), ...(extra.get(place) ?? [])])].filter((k) => poiStickerUrl(k));
    const base: StoredPing = place.pings[place.pings.length - 1] ??
      { id: `pin:${pin!.id}`, day: '', at: pin!.createdAt, name: place.name, center: place.center, address: pin!.place.address };
    return {
      ...base,
      name: place.name,
      center: place.center,
      ...(pin ? { pinId: pin.id } : {}),
      kind: kinds[0] ?? UNKNOWN_KIND,
      kinds: kinds.length ? kinds : [UNKNOWN_KIND],
    };
  }).sort((a, b) => b.at.localeCompare(a.at));
}

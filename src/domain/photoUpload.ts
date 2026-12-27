import type { PlaceRef } from '../types/course';
import type { Pin } from '../types/pin';
import { cameraPlaces, HERE_NAME, TYPED_PLACE_MAX } from './cameraPlaces';
import type { StoredPing } from './dayPings';
import { haversineMeters } from './geo';
import { EXCLUDE_RADIUS_M, isExcluded, type ExcludedPlace } from './privacy';
import { samePlace } from './visitedPlaces';

/** The last minute of a day. */
export const DAY_END = 1439;

/** A photo picked to add, and what is known (or was set by hand) of when and where. */
export interface UploadPhoto {
  id: string;
  /** YYYY-MM-DD, or null while it isn't known. */
  day: string | null;
  /** Minutes into the day (seconds as a fraction). */
  minutes: number | null;
  place: PlaceRef | null;
  /** Where the file says it was taken. */
  own: [number, number] | null;
}

/** A photo with its day, time and place: ready to add. */
export type PlacedPhoto<P extends UploadPhoto = UploadPhoto> = P & { day: string; minutes: number; place: PlaceRef };

export const isPlaced = <P extends UploadPhoto>(photo: P): photo is PlacedPhoto<P> => !!photo.day && photo.minutes !== null && !!photo.place;

/** Photos taken one after another at one place. */
export interface UploadStop<P extends UploadPhoto = UploadPhoto> {
  place: PlaceRef;
  from: number;
  to: number;
  photos: PlacedPhoto<P>[];
}

/** Two photos' places are one stop: the same place, or the same name within 50m. */
export const sameStop = (a: PlaceRef, b: PlaceRef) => a.id === b.id || samePlace(a, b);

/** A day's stops in time order; `skip` leaves a photo out (the one being moved). */
export function uploadStops<P extends UploadPhoto>(photos: readonly P[], day: string, skip?: string): UploadStop<P>[] {
  const out: UploadStop<P>[] = [];
  const list = photos.filter((p): p is PlacedPhoto<P> => p.id !== skip && p.day === day && isPlaced(p)).sort((a, b) => a.minutes - b.minutes);
  for (const photo of list) {
    const last = out[out.length - 1];
    if (last && sameStop(last.place, photo.place)) {
      last.photos.push(photo);
      last.to = photo.minutes;
    } else out.push({ place: photo.place, from: photo.minutes, to: photo.minutes, photos: [photo] });
  }
  return out;
}

/** The days the placed photos are on, oldest first. */
export const uploadDays = (photos: readonly UploadPhoto[]): string[] => [...new Set(photos.filter(isPlaced).map((p) => p.day))].sort();

/** Where a photo can go on a day: between two stops, before the first or after the last. */
export interface UploadGap {
  day: string;
  lo: number;
  hi: number;
  prev: PlaceRef | null;
  next: PlaceRef | null;
}

/** How far before the first stop and after the last a photo is offered. */
const OPEN_END = 120;

/**
 * A day's gaps, one more than its stops. `latest` is the last minute that has
 * been (now, on today): nothing is offered after it.
 */
export function uploadGaps(photos: readonly UploadPhoto[], day: string, latest = DAY_END, skip?: string): UploadGap[] {
  const stops = uploadStops(photos, day, skip);
  if (!stops.length) return [{ day, lo: 0, hi: latest, prev: null, next: null }];
  const gaps: UploadGap[] = stops.map((stop, i) => {
    const before = stops[i - 1];
    return { day, lo: Math.floor(before ? before.to : Math.max(0, stop.from - OPEN_END)), hi: Math.floor(stop.from), prev: before?.place ?? null, next: stop.place };
  });
  const last = stops[stops.length - 1];
  const lo = Math.floor(last.to);
  return [...gaps, { day, lo, hi: Math.max(lo, Math.min(latest, lo + OPEN_END)), prev: last.place, next: null }];
}

/** The time offered in a gap: its middle, on a five-minute mark where one fits. */
export function gapMiddle({ lo, hi }: Pick<UploadGap, 'lo' | 'hi'>): number {
  const middle = (lo + hi) / 2;
  const round = Math.round(middle / 5) * 5;
  return round > lo && round < hi ? round : Math.round(middle);
}

/** The room a time has: the gap it falls in, or between two photos of one stop. */
export function gapAt(photos: readonly UploadPhoto[], day: string, minutes: number, latest = DAY_END, skip?: string): UploadGap {
  const gap = uploadGaps(photos, day, latest, skip).find((g) => minutes >= g.lo && minutes <= g.hi + 1);
  if (gap) return gap;
  for (const { place, photos: list } of uploadStops(photos, day, skip)) {
    const after = list.findIndex((p) => p.minutes >= minutes);
    if (after > 0) return { day, lo: Math.floor(list[after - 1].minutes), hi: Math.floor(list[after].minutes), prev: place, next: place };
  }
  return { day, lo: 0, hi: latest, prev: null, next: null };
}

export const clock = (minutes: number): string => {
  const m = Math.floor(minutes);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** '45분', '1시간 15분'; empty for less than a minute. */
export function spanLabel(minutes: number): string {
  const m = Math.floor(minutes);
  if (m < 1) return '';
  const [h, rest] = [Math.floor(m / 60), m % 60];
  return [h && `${h}시간`, rest && `${rest}분`].filter(Boolean).join(' ');
}

/** The moment a day and its minutes stand for, on this phone's clock. */
export function takenAt(day: string, minutes: number): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, Math.round(minutes * 60));
}

/** A spot with nothing to call it by. */
export const PHOTO_SPOT_NAME = '사진 찍은 곳';

/**
 * The place a photo's coordinates stand for: one I've been to within 50m,
 * else a pin of mine there, else the spot itself by its address (`named`) —
 * the order the camera's 위치 선택 starts in. At a 제외 주소 it's the spot
 * itself under the name I gave that address, and it stays on this phone.
 */
export function photoPlace(center: [number, number], named: PlaceRef | null, pins: readonly Pin[], excluded: ExcludedPlace[], pings: readonly StoredPing[]): PlaceRef {
  const secret = excluded.find((e) => e.address.trim() && e.center && haversineMeters(e.center, center) <= EXCLUDE_RADIUS_M);
  if (secret) return { id: `here:${center[0]},${center[1]}`, name: secret.kind === 'home' ? '집' : secret.name?.trim() || PHOTO_SPOT_NAME, center };
  const spot: PlaceRef = { ...(named ?? { id: `here:${center[0]},${center[1]}` }), name: named?.name.trim() || PHOTO_SPOT_NAME, center };
  if (isExcluded(spot, excluded)) return spot;
  const { visited, others } = cameraPlaces(center, named, pins, [], excluded, pings);
  const mine = visited[0] ?? others.find((p) => pins.some((pin) => pin.place.id === p.id));
  return mine && mine.name !== HERE_NAME ? mine : spot;
}

/** Coordinates gathered into spots 50m wide, so each is named only once. */
export function photoSpots(centers: readonly [number, number][], radiusM = 50): { center: [number, number]; of: number[] }[] {
  const spots: { center: [number, number]; of: number[] }[] = [];
  centers.forEach((center, i) => {
    const near = spots.find((s) => haversineMeters(s.center, center) <= radiusM);
    if (near) near.of.push(i);
    else spots.push({ center, of: [i] });
  });
  return spots;
}

/** A place typed by hand, standing at `center`. Null while the name is blank. */
export function typedPlace(center: [number, number], name: string): PlaceRef | null {
  const typed = name.trim().slice(0, TYPED_PLACE_MAX);
  return typed ? { id: `typed:${center[0].toFixed(5)},${center[1].toFixed(5)}:${typed}`, name: typed, center } : null;
}

/** What an upload comes to: photos, days and stops. */
export function uploadTotals(photos: readonly UploadPhoto[]): { photos: number; days: number; places: number } {
  const days = uploadDays(photos);
  return { photos: photos.filter(isPlaced).length, days: days.length, places: days.reduce((n, day) => n + uploadStops(photos, day).length, 0) };
}

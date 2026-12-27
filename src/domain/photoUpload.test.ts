import { describe, expect, it } from 'vitest';
import type { PlaceRef } from '../types/course';
import { clock, gapAt, gapMiddle, photoPlace, photoSpots, spanLabel, takenAt, typedPlace, uploadDays, uploadGaps, uploadStops, uploadTotals, type UploadPhoto } from './photoUpload';

const place = (id: string, center: [number, number] = [127, 37.5]): PlaceRef => ({ id, name: id, center });
const palace = place('palace', [126.977, 37.579]);
const cafe = place('cafe', [126.97, 37.58]);
const at = (id: string, day: string | null, minutes: number | null, where: PlaceRef | null): UploadPhoto => ({ id, day, minutes, place: where, own: null });
const D = '2026-12-27';
const photos = [at('c', D, 860, cafe), at('a', D, 702, palace), at('b', D, 710.5, palace), at('d', D, 900, palace), at('e', '2026-12-26', 600, cafe), at('x', null, null, cafe), at('y', D, 800, null)];

describe('laying out picked photos', () => {
  it('gathers photos in a row at one place into a stop, in time order; coming back is another', () => {
    expect(uploadStops(photos, D).map((s) => [s.place.id, s.from, s.to, s.photos.map((p) => p.id)])).toEqual([
      ['palace', 702, 710.5, ['a', 'b']],
      ['cafe', 860, 860, ['c']],
      ['palace', 900, 900, ['d']],
    ]);
    expect(uploadDays(photos)).toEqual(['2026-12-26', D]);
    expect(uploadTotals(photos)).toEqual({ photos: 5, days: 2, places: 4 });
  });

  it('opens a gap before, between and after the stops, never past now', () => {
    const gaps = uploadGaps(photos, D, 930);
    expect(gaps.map((g) => [g.lo, g.hi, g.prev?.id ?? null, g.next?.id ?? null])).toEqual([
      [582, 702, null, 'palace'],
      [710, 860, 'palace', 'cafe'],
      [860, 900, 'cafe', 'palace'],
      [900, 930, 'palace', null],
    ]);
    expect(uploadGaps([], D, 500)).toEqual([{ day: D, lo: 0, hi: 500, prev: null, next: null }]);
    expect(gapAt(photos, D, 800).next?.id).toBe('cafe');
    // The photo being moved doesn't stand in its own way.
    expect(gapAt(photos, D, 860, undefined, 'c')).toMatchObject({ lo: 710, hi: 900 });
  });

  it('offers the middle on a five-minute mark, inside however narrow a gap', () => {
    expect(gapMiddle({ lo: 710, hi: 860 })).toBe(785);
    expect(gapMiddle({ lo: 701, hi: 703 })).toBe(702);
    expect(gapMiddle({ lo: 702, hi: 702 })).toBe(702);
  });

  it('writes times and spans', () => {
    expect([clock(0), clock(702.9), clock(1439)]).toEqual(['00:00', '11:42', '23:59']);
    expect([spanLabel(0.5), spanLabel(45), spanLabel(60), spanLabel(75)]).toEqual(['', '45분', '1시간', '1시간 15분']);
    const date = takenAt(D, 702.5);
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()]).toEqual([2026, 11, 27, 11, 42, 30]);
  });
});

describe('the place a photo stands for', () => {
  const here: [number, number] = [126.9771, 37.5791];
  const named = { ...place('pin:1', here), name: '사직로 161' };
  const ping = { id: 'p1', day: D, at: '2026-12-01T00:00:00.000Z', name: '경복궁', center: palace.center };

  it('is one I have been to, else the address it is at', () => {
    expect(photoPlace(here, named, [], [], [ping]).name).toBe('경복궁');
    expect(photoPlace(here, named, [], [], []).name).toBe('사직로 161');
    expect(photoPlace(here, null, [], [], [])).toMatchObject({ name: '사진 찍은 곳', center: here });
  });

  it('goes by the name I gave a 제외 주소', () => {
    const home = { id: 'home', kind: 'home' as const, address: '사직로 1', center: here };
    expect(photoPlace(here, named, [], [home], [ping])).toMatchObject({ name: '집', center: here });
    expect(photoPlace(here, null, [], [{ ...home, kind: 'other', name: '회사' }], []).name).toBe('회사');
  });

  it('names a spot once for all the photos within 50m', () => {
    expect(photoSpots([here, [126.9772, 37.5791], [127, 37.5]]).map((s) => s.of)).toEqual([[0, 1], [2]]);
  });

  it('typed by hand stands where the photo is; two names there are two places', () => {
    expect(typedPlace(here, '  ')).toBeNull();
    expect(typedPlace(here, ' 우리만 아는 집 ')).toMatchObject({ name: '우리만 아는 집', center: here });
    expect(typedPlace(here, 'a')?.id).not.toBe(typedPlace(here, 'b')?.id);
  });
});

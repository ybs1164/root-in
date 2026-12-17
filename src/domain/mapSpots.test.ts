import { describe, expect, it } from 'vitest';
import type { Pin } from '../types/pin';
import type { StoredPing } from './dayPings';
import { mapSpots } from './mapSpots';

let n = 0;
const ping = (name: string, kind: string | undefined, lon = 127, more: Partial<StoredPing> = {}): StoredPing =>
  ({ id: `p${++n}`, day: '2026-12-11', at: `2026-12-11T10:${String(n).padStart(2, '0')}:00.000Z`, name, center: [lon, 37.5], kind, ...more } as StoredPing);
const pin = (id: string, name: string, kind?: string, lon = 127, placeId = id): Pin =>
  ({ id, userId: 'u', categoryId: 'none', createdAt: '2026-12-01T00:00:00.000Z', place: { id: placeId, name, center: [lon, 37.5], kind } } as Pin);
const none = new Set<string>();

describe('mapSpots', () => {
  it('makes pings of one name nearby one place, the same sticker once, different ones side by side', () => {
    const spots = mapSpots([ping('카페', 'cafe'), ping('카페', 'cafe', 127.0001), ping('카페', 'bar')], [], none);
    expect(spots.map((s) => [s.name, s.kinds])).toEqual([['카페', ['cafe', 'bar']]]);
    expect(spots[0].center).toEqual([127, 37.5]);
  });

  it('keeps another name at the same spot, and the same name far away, as their own places', () => {
    const spots = mapSpots([ping('카페', 'cafe'), ping('서점', 'cafe'), ping('카페', 'cafe', 127.01)], [], none);
    expect(spots.map((s) => s.name).sort()).toEqual(['서점', '카페', '카페']);
  });

  it('draws a place and its pin once, by the pin\'s name, and a pin never pinged too', () => {
    const visit = ping('카페', 'cafe');
    const pins = [pin('a', '단골 카페', 'cafe', 127, `visit:${visit.id}`), pin('b', '공원', 'park', 127.02)];
    const spots = mapSpots([visit], pins, new Set(['a', 'b']));
    expect(spots.map((s) => [s.name, s.pinId, s.kinds])).toEqual([['단골 카페', 'a', ['cafe']], ['공원', 'b', ['park']]]);
  });

  it('leaves out a place whose pin is filtered out', () => {
    expect(mapSpots([ping('카페', 'cafe')], [pin('a', '카페', 'cafe')], none)).toEqual([]);
  });

  it('shows every sticker one ping was sent with, and a building only when none is known', () => {
    expect(mapSpots([ping('카페', 'cafe', 127, { moreKinds: ['bar'] }), ping('카페', undefined)], [], none)[0].kinds).toEqual(['cafe', 'bar']);
    expect(mapSpots([ping('어딘가', undefined)], [], none)[0].kinds).toEqual(['building']);
  });
});

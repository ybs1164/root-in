import { describe, expect, it } from 'vitest';
import { firstFreeColor, takenColors, MEMBER_COLORS, MEMBER_COLOR_NAMES, cleanGroupName, focusPoints, groupPingCount, memberColor, tilePaths, newPingCount, newMemberPings, photoPings, passRoute, viewerStep, groupPingKey, groupPingKeys, sharedPlaces, mergeSamePlace, photoPlaces, pingPhotos, pingStickers, memberPhotoItems, metPairs, photoKey, placeTime, isGroupBirthday, readPingDays, withMyPingDays, dayPingers, orderGroups, moveId, withoutPhotos, withPlaceKinds, pingLookKey, edgeLookKey, withGroupLook, readGroupLooks, readGroupCoverOverride, withCoverOverrides, effectiveCover, coverTintClass, groupTheme, type Group } from './groups';

const member = (userId: string, slot: number, pings: [number, number][]) => ({
  userId,
  slot,
  color: slot,
  nickname: `n${slot}`,
  alias: null,
  photo: null,
  pings: pings.map((center, i) => ({ at: `2026-10-16T0${i}:00:00.000Z`, center })),
});

const group = (id: string, members = [member('a', 0, [[126.9, 37.5], [127.0, 37.6]]), member('b', 1, [[126.95, 37.55]])]): Group => ({
  id,
  name: id,
  cover: 0,
  inviteSlug: 'abcdefgh',
  mine: true,
  members,
});

describe('groups', () => {
  it('has a colour of its own for each of a group\'s 20 places', () => {
    expect(MEMBER_COLORS).toHaveLength(20);
    expect(MEMBER_COLOR_NAMES).toHaveLength(20);
    expect(new Set(MEMBER_COLOR_NAMES).size).toBe(20);
    expect(memberColor(0)).toBe('var(--member-0)');
    expect(memberColor(19)).toBe('var(--member-19)');
  });

  it('gives a joiner the first colour nobody has, and none when all are taken', () => {
    expect(firstFreeColor([])).toBe(0);
    expect(firstFreeColor([{ color: 0 }, { color: 1 }, { color: 3 }])).toBe(2);
    expect(firstFreeColor(MEMBER_COLORS.map((color) => ({ color })))).toBeNull();
  });

  it("blocks the other members' colours, not mine", () => {
    const g = group('g', [{ ...member('a', 0, []), color: 4 }, { ...member('b', 1, []), color: 9 }]);
    expect([...takenColors(g, 'a')]).toEqual([9]);
    expect([...takenColors(g, null)].sort()).toEqual([4, 9]);
  });

  it('trims and caps group names', () => {
    expect(cleanGroupName('  대학 동기  ')).toBe('대학 동기');
    expect(cleanGroupName('가'.repeat(30))).toHaveLength(12);
  });

  it('counts pings and picks the points to fit (one member or all)', () => {
    const g = group('g');
    expect(groupPingCount(g)).toBe(3);
    expect(focusPoints(g, null)).toHaveLength(3);
    expect(focusPoints(g, 'b')).toEqual([[126.95, 37.55]]);
  });

  it('fits the tile map inside its margin with north up', () => {
    const paths = tilePaths(group('g'), 100);
    expect(paths).toHaveLength(2);
    const all = paths.flatMap((p) => p.points);
    for (const [x, y] of all) {
      expect(x).toBeGreaterThanOrEqual(15);
      expect(x).toBeLessThanOrEqual(85);
      expect(y).toBeGreaterThanOrEqual(15);
      expect(y).toBeLessThanOrEqual(85);
    }
    // The northern ping (37.6) is drawn higher (smaller y) than the southern one.
    expect(paths[0].points[1][1]).toBeLessThan(paths[0].points[0][1]);
    expect(tilePaths(group('e', []), 100)).toEqual([]);
  });
});

describe('newPingCount', () => {
  const group = (pings: Record<string, string[]>): Group => ({
    id: 'g',
    name: 'g',
    cover: 0,
    inviteSlug: 's',
    mine: false,
    members: Object.entries(pings).map(([userId, ats], slot) => ({ userId, slot, color: slot, nickname: userId, alias: null, photo: null, pings: ats.map((at) => ({ at, center: [127, 37.5] as [number, number] })) })),
  });

  it('counts other members\' pings that were not there when I opened the group', () => {
    const before = group({ me: ['a'], ann: ['b'], bo: [] });
    const seen = groupPingKeys(before);
    expect(newPingCount(before, 'me', seen)).toBe(0);
    const after = group({ me: ['a', 'c'], ann: ['b', 'd'], bo: ['e'] });
    expect(newPingCount(after, 'me', seen)).toBe(2); // mine (c) never counts
  });

  it('a group never opened counts all of their pings', () => {
    expect(newPingCount(group({ me: ['a'], ann: ['b', 'c'] }), 'me', undefined)).toBe(2);
  });
});

describe('metPairs', () => {
  it('pairs the members who were at the same place, each pair once', () => {
    const members = [member('a', 0, [[127, 37.5], [127.1, 37.6]]), member('b', 1, [[127.0002, 37.5001]]), member('c', 2, [[127.3, 37.7]])];
    expect(metPairs(members)).toEqual([['a', 'b']]);
    expect(metPairs([members[0], members[2]])).toEqual([]);
  });
});

describe('withPlaceKinds', () => {
  const here: [number, number] = [127, 37.5];
  const near: [number, number] = [127.0002, 37.5001]; // ~20 m
  const away: [number, number] = [127.01, 37.51];
  const at = '2026-12-12T01:00:00.000Z';

  it("gives my pings the sticker of the place this phone knows there by the same name, the freshest first", () => {
    const known = [
      { center: near, name: '카페', kind: 'pick-cinema-popcorn' as const },
      { center: here, name: '카페', kind: 'cafe' as const },
      { center: here, name: '시장', kind: 'market' as const },
    ];
    const out = withPlaceKinds(
      [
        { at, center: here, name: '카페', photo: 'a.jpg' },
        { at, center: away, name: '카페', photo: 'b.jpg' },
        { at, center: here, name: '시장', photo: 'c.jpg', kind: 'bar' },
      ],
      known,
    );
    expect(out.map((p) => p.kind)).toEqual(['pick-cinema-popcorn', undefined, 'bar']);
  });

  it('keeps the sticker when photos from one place merge', () => {
    const [merged] = mergeSamePlace([
      { at, center: here, name: '카페', photo: 'a.jpg', kind: 'cafe' },
      { at: '2026-12-12T02:00:00.000Z', center: near, name: '카페', photo: 'b.jpg' },
    ]);
    expect(merged.kind).toBe('cafe');
    expect(pingStickers(merged)).toEqual([{ kind: 'cafe', photo: 0 }]);
  });

  it('keeps every photo\'s own sticker when photos from one place merge', () => {
    const [merged] = mergeSamePlace([
      { at, center: here, name: '카페', photo: 'a.jpg', kind: 'cafe' },
      { at: '2026-12-12T02:00:00.000Z', center: near, name: '카페', photo: 'b.jpg' },
      { at: '2026-12-12T03:00:00.000Z', center: near, name: '카페', photo: 'c.jpg', kind: 'bar' },
      { at: '2026-12-12T04:00:00.000Z', center: near, name: '카페', photo: 'd.jpg', kind: 'bar' },
    ]);
    expect(merged.kinds).toEqual(['cafe', null, 'bar', 'bar']);
    expect(pingStickers(merged)).toEqual([{ kind: 'cafe', photo: 0 }, { kind: 'bar', photo: 2 }, { kind: 'bar', photo: 3 }]);
  });
});

describe('mergeSamePlace', () => {
  const at = (h: number) => `2026-10-29T0${h}:00:00.000Z`;
  const here: [number, number] = [127, 37.5];
  const near: [number, number] = [127.0002, 37.5001]; // ~20 m
  const away: [number, number] = [127.01, 37.51];

  it('makes photos sent from one place in a row one ping, the newest on top', () => {
    const merged = mergeSamePlace([
      { at: at(1), center: here, name: '카페', photo: 'a.jpg' },
      { at: at(2), center: near, name: '카페', photo: 'b.jpg' },
      { at: at(3), center: here, name: '카페', photo: 'c.jpg' },
    ]);
    expect(merged).toEqual([{ at: at(3), from: at(1), center: here, name: '카페', photo: 'c.jpg', photos: ['a.jpg', 'b.jpg', 'c.jpg'], photoAts: [at(1), at(2), at(3)] }]);
    expect(pingPhotos(merged[0])).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
    // Each photo keeps its own time: the tapped one's, else the newest's.
    const clock = (iso: string) => `${String(new Date(iso).getHours()).padStart(2, '0')}:00`;
    expect(placeTime(merged[0], 0)).toBe(clock(at(1)));
    expect(placeTime(merged[0])).toBe(clock(at(3)));
  });

  it('takes a TODAY ping and the photos after it at that place together', () => {
    expect(mergeSamePlace([{ at: at(1), center: here, name: '카페' }, { at: at(2), center: here, name: '카페', photo: 'a.jpg' }])).toEqual([
      { at: at(2), from: at(1), center: here, name: '카페', photo: 'a.jpg', photoAts: [at(2)] },
    ]);
    // A photo, then the TODAY ping it put there later: the photo's time, not the ping's.
    const [later] = mergeSamePlace([{ at: at(1), center: here, name: '카페', photo: 'a.jpg' }, { at: at(2), center: here, name: '카페' }]);
    expect(placeTime(later)).toBe(placeTime({ at: at(1), center: here }));
  });

  it('keeps another place, a differently named one next door, and coming back as their own pings', () => {
    const pings = [
      { at: at(1), center: here, name: '카페', photo: 'a.jpg' },
      { at: at(2), center: near, name: '서점', photo: 'b.jpg' },
      { at: at(3), center: away, name: '공원' },
      { at: at(4), center: here, name: '카페', photo: 'c.jpg' },
    ];
    expect(mergeSamePlace(pings).map((p) => p.at)).toEqual([at(1), at(2), at(3), at(4)]);
    expect(pingPhotos({ at: at(1), center: here })).toEqual([]);
  });
});

describe('group looks', () => {
  const at = (h: number) => `2026-10-29T0${h}:00:00.000Z`;
  it('keeps a merged place by its first ping, so a new photo there keeps its shape', () => {
    const [place, next] = mergeSamePlace([
      { at: at(1), center: [127, 37.5], name: '카페' },
      { at: at(2), center: [127, 37.5], name: '카페', photo: 'a.jpg' },
      { at: at(3), center: [127.01, 37.51], name: '공원' },
    ]);
    expect(pingLookKey(place)).toBe(at(1));
    expect(edgeLookKey(place, next)).toBe(`${at(1)}>${at(3)}`);
  });

  it('sets and clears a look, and reads only good ones from the server', () => {
    const set = withGroupLook(undefined, 'ping', at(1), 'star');
    expect(set).toEqual({ pings: { [at(1)]: 'star' }, edges: {} });
    expect(withGroupLook(set, 'ping', at(1), null)).toEqual({ pings: {}, edges: {} });
    expect(readGroupLooks({ pings: { [at(1)]: 'heart', [at(2)]: 'rocket', 'x': 'dot' }, edges: { [`${at(1)}>${at(2)}`]: 'dashed' } })).toEqual({
      pings: { [at(1)]: 'heart' },
      edges: { [`${at(1)}>${at(2)}`]: 'dashed' },
    });
    expect(readGroupLooks({ pings: {}, edges: {} })).toBeUndefined();
    expect(readGroupLooks('nope')).toBeUndefined();
  });
});

describe('memberPhotoItems', () => {
  it('pages every stacked photo in both directions and keeps its map selection across places', () => {
    const here: [number, number] = [127, 37.5];
    const away: [number, number] = [127.1, 37.6];
    const pings = mergeSamePlace([
      { at: '2026-10-29T01:00:00Z', center: here, photo: 'a.jpg' },
      { at: '2026-10-29T02:00:00Z', center: here, photo: 'b.jpg' },
      { at: '2026-10-29T03:00:00Z', center: away },
      { at: '2026-10-29T04:00:00Z', center: here, photo: 'c.jpg' },
      { at: '2026-10-29T05:00:00Z', center: here, photo: 'd.jpg' },
      { at: '2026-10-29T06:00:00Z', center: away, photo: 'e.jpg' },
    ]);
    const items = memberPhotoItems(pings);
    expect(items).toEqual([
      { seq: 0, photo: 0, url: 'a.jpg' },
      { seq: 0, photo: 1, url: 'b.jpg' },
      { seq: 2, photo: 0, url: 'c.jpg' },
      { seq: 2, photo: 1, url: 'd.jpg' },
      { seq: 3, photo: 0, url: 'e.jpg' },
    ]);
    // Opening the newest photo of the first stack can go back within it or on to the next photo.
    const opened = items.findIndex((item) => item.seq === 0 && item.photo === 1);
    expect(items[viewerStep(opened, -1, items.length)!].url).toBe('a.jpg');
    expect(items[viewerStep(opened, 1, items.length)!].url).toBe('c.jpg');
    for (const item of items) expect(pingPhotos(pings[item.seq])[item.photo]).toBe(item.url);
    expect(viewerStep(0, -1, items.length)).toBeNull();
    expect(viewerStep(items.length - 1, 1, items.length)).toBeNull();
  });

  it('has no viewer items for a day without photos', () => {
    expect(memberPhotoItems([])).toEqual([]);
    expect(memberPhotoItems([{ at: '2026-10-29T01:00:00Z', center: [127, 37.5] }])).toEqual([]);
  });
});

describe('a place deleted in a group', () => {
  const url = (id: string) => `https://x.supabase.co/storage/v1/object/public/group-photos/00000000-0000-0000-0000-000000000000/${id}.jpg`;
  it('is only photos: a TODAY ping alone makes no place, and a place goes with its last photo', () => {
    const today = { at: '2026-10-19T00:30:00.000Z', center: [127.1, 37.6] as [number, number], name: '카페' };
    const shot1 = { at: '2026-10-19T01:00:00.000Z', center: [127, 37.5] as [number, number], name: '대학', photo: url('photo01') };
    const shot2 = { at: '2026-10-19T01:10:00.000Z', center: [127, 37.5] as [number, number], name: '대학', photo: url('photo02') };
    expect(photoPlaces([today])).toEqual([]);
    const [place] = photoPlaces([today, shot1, shot2]);
    expect(pingPhotos(place)).toEqual([url('photo01'), url('photo02')]);
    // Photo 1 deleted: the place stays with photo 2.
    const one = photoPlaces(withoutPhotos([today, shot1, shot2], new Set([photoKey(url('photo01'))!])));
    expect(one.map(pingPhotos)).toEqual([[url('photo02')]]);
    // Photo 2 deleted too: the place is gone.
    expect(photoPlaces(withoutPhotos([today, shot1, shot2], new Set([photoKey(url('photo01'))!, photoKey(url('photo02'))!])))).toEqual([]);
  });

  it('drops the photos just deleted, before the next read does', () => {
    const pings = [
      { at: '2026-10-19T01:00:00.000Z', center: [127, 37.5] as [number, number], name: 'A' },
      { at: '2026-10-19T01:10:00.000Z', center: [127, 37.5] as [number, number], name: 'A', photo: url('photo01') },
      { at: '2026-10-19T01:20:00.000Z', center: [127, 37.5] as [number, number], name: 'A', photo: url('photo02') },
    ];
    expect(withoutPhotos(pings, new Set(['00000000-0000-0000-0000-000000000000/photo01.jpg'])).map((p) => p.photo)).toEqual([undefined, url('photo02')]);
    expect(withoutPhotos(pings, new Set())).toBe(pings);
  });
});

describe('newMemberPings', () => {
  it('counts only the pings since I last had that member picked', () => {
    const ann = member('ann', 0, [[126.9, 37.5], [127.0, 37.6], [127.1, 37.6]]);
    expect(newMemberPings(ann, undefined)).toBe(3);
    const seen = ann.pings.slice(0, 2).map((p) => groupPingKey(ann, p));
    expect(newMemberPings(ann, seen)).toBe(1);
    expect(newMemberPings(ann, [...seen, groupPingKey(ann, ann.pings[2])])).toBe(0);
  });
});

describe('photoPings', () => {
  const withPhotos = (n: number, photos: number[]) => {
    const m = member('ann', 0, Array.from({ length: n }, (_, k) => [126.9 + k * 0.01, 37.5] as [number, number]));
    m.pings = m.pings.map((p, i) => (photos.includes(i) ? { ...p, photo: `p${i}.jpg` } : p));
    return m;
  };

  it('shows every ping that has a photo, however many', () => {
    expect([...photoPings(withPhotos(8, [0, 1, 2, 4, 6]))]).toEqual([0, 1, 2, 4, 6]);
    expect([...photoPings(withPhotos(3, [0, 1, 2]))]).toEqual([0, 1, 2]);
    expect(photoPings(withPhotos(3, [])).size).toBe(0);
  });
});

describe('passRoute', () => {
  it('keeps a short day whole and cuts a long one to its first and last places', () => {
    expect(passRoute(['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(passRoute(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toEqual(['a', null, 'e', 'f', 'g']);
  });
});

describe('viewerStep', () => {
  it('pages the big photo and stops at both ends', () => {
    expect(viewerStep(0, 1, 3)).toBe(1);
    expect(viewerStep(2, 1, 3)).toBeNull();
    expect(viewerStep(0, -1, 3)).toBeNull();
    expect(viewerStep(2, -1, 3)).toBe(1);
  });
});

describe('sharedPlaces', () => {
  it('gathers pings where another member was within 50m into one place at the earliest spot, by distance not id', () => {
    const a = member('a', 0, [[127.0, 37.5], [127.1, 37.6]]);
    // ~20m east of a's first ping, an hour later; the second is far from everything.
    const b = { ...member('b', 1, [[127.0002, 37.5], [127.3, 37.7]]) };
    b.pings[0] = { ...b.pings[0], at: '2026-10-16T05:00:00.000Z' };
    const places = sharedPlaces([b, a]);
    expect(places).toHaveLength(1);
    expect(places[0].center).toEqual([127.0, 37.5]);
    expect(places[0].pings.map((p) => `${p.member.userId}${p.seq}`)).toEqual(['a0', 'b0']);
  });

  it('chains pings a few metres apart into one place', () => {
    const a = member('a', 0, [[127.0, 37.5]]);
    const b = member('b', 1, [[127.0004, 37.5]]);
    const c = member('c', 2, [[127.0008, 37.5]]);
    expect(sharedPlaces([a, b, c])[0].pings).toHaveLength(3);
  });

  it("makes one member's own pings at the same place one place too, a lone ping none", () => {
    const a = member('a', 0, [[127.0, 37.5], [127.0001, 37.5]]);
    const places = sharedPlaces([a, member('b', 1, [[128, 36]])]);
    expect(places.map((p) => p.pings.map(({ member: m, seq }) => [m.userId, seq]))).toEqual([[['a', 0], ['a', 1]]]);
  });
});

describe('group calendar days', () => {
  it('reads the server pairs, skipping bad rows and repeats', () => {
    expect(
      readPingDays([
        { day: '2026-10-27', user_id: 'a' },
        { day: '2026-10-27', user_id: 'a' },
        { day: '2026-10-27', user_id: 'b' },
        { day: '10/28', user_id: 'a' },
        { day: '2026-10-28', user_id: 7 },
        null,
      ]),
    ).toEqual({ '2026-10-27': ['a', 'b'] });
    expect(readPingDays('nope')).toEqual({});
  });

  it('adds my own days and picks faces in the group order', () => {
    const days = withMyPingDays({ '2026-10-27': ['b'] }, 'me', ['2026-10-27', '2026-10-28']);
    expect(days).toEqual({ '2026-10-27': ['b', 'me'], '2026-10-28': ['me'] });
    const face = (userId: string, slot: number) => ({ userId, slot, color: slot, nickname: userId, alias: null, photo: null, pings: [] });
    const group = { id: 'g', name: 'g', cover: 0, inviteSlug: 'abcdefgh', mine: true, members: [face('me', 0), face('b', 1), face('c', 2)] };
    expect(dayPingers(group, days['2026-10-27']).map((m) => m.userId)).toEqual(['me', 'b']);
    expect(dayPingers(group, undefined)).toEqual([]);
  });
});

describe('photoKey', () => {
  it('reads the bucket path off a sent photo\'s address, as the gallery keys stars and hearts', () => {
    const path = '0f8a2c1e-1111-4222-8333-944455556666/abcdef1234.jpg';
    expect(photoKey(`https://x.supabase.co/storage/v1/object/public/group-photos/${path}`)).toBe(path);
    expect(photoKey(`https://x.supabase.co/storage/v1/object/public/group-photos/${path}?v=1`)).toBe(path);
    expect(photoKey('https://elsewhere.example/a.jpg')).toBeNull();
    expect(photoKey(undefined)).toBeNull();
    const demo = photoKey('data:image/png;base64,AAAA');
    expect(demo).toMatch(/^demo\/u[0-9a-z]+$/);
    expect(photoKey('data:image/png;base64,AAAA')).toBe(demo);
  });
});

describe('isGroupBirthday', () => {
  it('is the day the group was made and the same date every year after', () => {
    const made = new Date(2026, 9, 28, 15).toISOString();
    expect(isGroupBirthday('2026-10-28', made)).toBe(true);
    expect(isGroupBirthday('2027-10-28', made)).toBe(true);
    expect(isGroupBirthday('2025-10-28', made)).toBe(false);
    expect(isGroupBirthday('2026-10-29', made)).toBe(false);
    expect(isGroupBirthday('2026-10-28', undefined)).toBe(false);
  });
});

describe('orderGroups / moveId', () => {
  const gs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  it('puts dragged groups first in their order, the rest after in their own', () => {
    expect(orderGroups(gs, ['c', 'a']).map((g) => g.id)).toEqual(['c', 'a', 'b', 'd']);
    expect(orderGroups(gs, ['gone', 'd']).map((g) => g.id)).toEqual(['d', 'a', 'b', 'c']);
    expect(orderGroups(gs, []).map((g) => g.id)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('moves one id to an index', () => {
    expect(moveId(['a', 'b', 'c', 'd'], 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveId(['a', 'b', 'c', 'd'], 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveId(['a', 'b', 'c'], 'b', 9)).toEqual(['a', 'c', 'b']);
  });
});

describe('MY COVER override (2026-11-15)', () => {
  it('reads a stored override, checked', () => {
    expect(readGroupCoverOverride({ cover: 3, swatch: 'matcha' })).toEqual({ cover: 3, swatch: 'matcha' });
    expect(readGroupCoverOverride({ cover: 2 })).toEqual({ cover: 2 });
    expect(readGroupCoverOverride({ cover: 2, swatch: 'not-a-theme' })).toEqual({ cover: 2 });
    expect(readGroupCoverOverride({ cover: 99 })).toBeUndefined();
    expect(readGroupCoverOverride({ cover: -1 })).toBeUndefined();
    expect(readGroupCoverOverride('nope')).toBeUndefined();
    expect(readGroupCoverOverride({ cover: 1, photo: 'me.jpg' })).toEqual({ cover: 1, photo: 'me.jpg' });
    expect(readGroupCoverOverride({ cover: 1, photo: '' })).toEqual({ cover: 1 });
    expect(readGroupCoverOverride({ cover: 1, photo: 3 })).toEqual({ cover: 1 });
  });

  it('sets coverOverride from a map of overrides, by group id, mine only', () => {
    const gs = [{ id: 'a', cover: 0 }, { id: 'b', cover: 1 }] as unknown as Group[];
    const out = withCoverOverrides(gs, { b: { cover: 5, swatch: 'strawberry' } });
    expect(out[0].coverOverride).toBeUndefined();
    expect(out[1].coverOverride).toEqual({ cover: 5, swatch: 'strawberry' });
    expect(withCoverOverrides(gs, {})).toBe(gs);
  });

  it('shows the override in place of the maker\'s cover/photo, with its tint class', () => {
    const maker = { cover: 0, coverPhoto: 'x.jpg' };
    expect(effectiveCover(maker)).toEqual({ cover: 0, photo: 'x.jpg', tintClass: '' });
    const mine = { ...maker, coverOverride: { cover: 4, swatch: 'matcha' as const } };
    expect(effectiveCover(mine)).toEqual({ cover: 4, photo: null, tintClass: 'cover-tint cover-tint--matcha' });
    expect(coverTintClass(undefined)).toBe('');
    // A personal photo (2026-11-15) wins over the override's own shape/swatch, untinted.
    const myPhoto = { ...maker, coverOverride: { cover: 4, swatch: 'matcha' as const, photo: 'me.jpg' } };
    expect(effectiveCover(myPhoto)).toEqual({ cover: 4, photo: 'me.jpg', tintClass: '' });
  });
});

describe('groupTheme', () => {
  it("is the maker's cover colour for everyone without a MY COVER of their own", () => {
    expect(groupTheme({ coverSwatch: 'choco' })).toBe('choco');
    expect(groupTheme({})).toBeUndefined();
  });

  it('is my own MY COVER colour over the maker\'s', () => {
    expect(groupTheme({ coverSwatch: 'choco', coverOverride: { cover: 2, swatch: 'strawberry' } })).toBe('strawberry');
    // A MY COVER photo carries no colour of its own: the maker's still shows.
    expect(groupTheme({ coverSwatch: 'choco', coverOverride: { cover: 2, photo: 'me.jpg' } })).toBe('choco');
  });
});

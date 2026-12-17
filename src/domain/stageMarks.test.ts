import { describe, expect, it } from 'vitest';
import type { StoredPing } from './dayPings';
import { mapSpots } from './mapSpots';
import { AREA_STICKERS_MAX, DONG_GROW_MAX, pickAreaStickers, pingSpots, stageGrow, stickerBudget, stickerGridSize } from './stageMarks';

let n = 0;
const ping = (kind: string, lon: number, lat = 37.5): StoredPing =>
  ({ id: `p${++n}`, day: '2026-12-11', at: `2026-12-11T10:${String(n % 60).padStart(2, '0')}:00`, name: kind, center: [lon, lat], kind } as StoredPing);
const kindsOf = (list: StoredPing[]) => list.map((p) => p.kind);

describe('stageGrow', () => {
  it('scales B stickers by how far the map zoomed from their layout', () => {
    expect(stageGrow(100, 100)).toBe(1);
    expect(stageGrow(100, 25)).toBeCloseTo(4 ** 0.3);
    expect(stageGrow(100, 200)).toBeCloseTo(0.5 ** 0.3);
  });

  it('stays within bounds and survives bad input', () => {
    expect(stageGrow(100, 1)).toBe(1.8);
    expect(stageGrow(100, 10_000)).toBe(0.7);
    expect(stageGrow(0, 10)).toBe(1);
    expect(stageGrow(100, Number.NaN)).toBe(1);
    expect(stageGrow(100, 1, DONG_GROW_MAX)).toBe(DONG_GROW_MAX);
  });
});

describe('stickerBudget', () => {
  it('gives small land one sticker and big land more, up to the cap', () => {
    expect(stickerBudget(0)).toBe(1);
    expect(stickerBudget(22 * 22 * 3 * 4)).toBe(4);
    expect(stickerBudget(1e9)).toBe(AREA_STICKERS_MAX);
  });
});

describe('pickAreaStickers', () => {
  const pings = [
    ...[0, 1, 2, 3, 4, 5].map((i) => ping('cafe', 127 + i * 0.01)),
    ping('restaurant', 127.1), ping('restaurant', 127.11),
    ping('park', 127.2),
  ];

  it('shows every kind before a second of any, the most pinged kind getting the extras', () => {
    expect(kindsOf(pickAreaStickers(pings, 3)).sort()).toEqual(['cafe', 'park', 'restaurant']);
    const five = kindsOf(pickAreaStickers(pings, 5));
    expect(five.filter((k) => k === 'cafe').length).toBe(3);
    expect(new Set(five).size).toBe(3);
  });

  it('drops the rarest kinds first when the land is small', () => {
    expect(kindsOf(pickAreaStickers(pings, 1))).toEqual(['cafe']);
    expect(kindsOf(pickAreaStickers(pings, 2))).toEqual(['cafe', 'restaurant']);
  });

  it('never shows more than there are spots, one per spot', () => {
    const same = [ping('cafe', 127), ping('cafe', 127), ping('cafe', 127.5)];
    expect(pickAreaStickers(same, 8)).toHaveLength(2);
  });

  it("spreads a kind's stickers apart", () => {
    const cafes = [ping('cafe', 127), ping('cafe', 127.001), ping('cafe', 128)];
    const two = pickAreaStickers(cafes, 2).map((p) => p.center[0]);
    expect(two).toContain(128);
  });
});

describe('pingSpots', () => {
  it('names the places only when asked (C and D), cut short', () => {
    const spots = mapSpots([{ ...ping('cafe', 127), name: '아주아주긴카페이름입니다' }], [], new Set());
    expect(pingSpots(spots)[0].caption).toBeUndefined();
    expect(pingSpots(spots, true)[0].caption).toBe('아주아주긴카페이름…');
  });
});

describe('stickerGridSize', () => {
  it('lays up to three in a row, four two by two', () => {
    expect(stickerGridSize(1, 22)).toEqual({ w: 22, h: 22 });
    expect(stickerGridSize(3, 22)).toEqual({ w: 70, h: 22 });
    expect(stickerGridSize(4, 22)).toEqual({ w: 46, h: 46 });
  });
});

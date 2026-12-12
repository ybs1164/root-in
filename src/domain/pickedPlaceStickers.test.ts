import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PICKED_GROUPS, pickedSticker } from './pickedPlaceStickers';
import { cleanPlaceKind, isPlaceKind, kindIcon } from './placeKinds';
import { poiAppearance, poiStickerUrl, stickerBounds } from './poiAppearance';
import { groupOf, saleGroups, startSticker, stickerSections } from './stickerChoices';
import type { PlaceRef } from '../types/course';

const first = PICKED_GROUPS[0].kinds[0];
const place = (kind?: string): PlaceRef => ({ id: 'p', name: '어딘가', address: '', lat: 37.5, lng: 127, kind }) as unknown as PlaceRef;

describe('picked place stickers', () => {
  it('has artwork and a measured size for every sticker in a group', () => {
    expect(PICKED_GROUPS.length).toBeGreaterThan(0);
    for (const g of PICKED_GROUPS) {
      expect(g.kinds).toContain(g.cover);
      for (const kind of g.kinds) {
        expect(existsSync(`public/poi-stickers/picks/${kind}.png`)).toBe(true);
        const s = pickedSticker(kind)!;
        expect(s.scale).toBeGreaterThan(0.5);
        expect(s.bounds[0]).toBeLessThan(s.bounds[2]);
      }
    }
  });

  it('is a place kind that passes stored and shared data, with no icon of its own', () => {
    expect(isPlaceKind(first)).toBe(true);
    expect(cleanPlaceKind(place(first)).kind).toBe(first);
    expect(isPlaceKind('pick-nope-nothing')).toBe(false);
    expect(cleanPlaceKind(place('pick-nope-nothing')).kind).toBeUndefined();
    expect(kindIcon(first)).toBeNull();
  });

  it('draws from its own file at its measured scale', () => {
    expect(poiStickerUrl(first)).toMatch(new RegExp(`poi-stickers/picks/${first}\\.png$`));
    expect(poiAppearance(place(first)).artScale).toBe(pickedSticker(first)!.scale);
    expect(stickerBounds(first)).toEqual(pickedSticker(first)!.bounds);
  });

  it('is on sale in the shop and in 스티커 선택 only once got', () => {
    const label = PICKED_GROUPS[0].label;
    expect(saleGroups().map((g) => g.label)).toContain(label);
    expect(stickerSections().some((s) => s.label === label)).toBe(false);
    expect(stickerSections([label]).at(-1)?.kinds).toContain(first);
    expect(groupOf(first)?.label).toBe(label);
    expect(startSticker(place(first))).toBe(first);
  });
});

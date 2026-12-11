import { describe, expect, it } from 'vitest';
import { APPROVED_POI_STICKERS } from './poiStickerKinds';
import { startSticker, stickerSections } from './stickerChoices';

const place = { id: 'p', name: '카페', center: [127, 37.5] as [number, number] };

describe('stickerSections', () => {
  it('offers every approved sticker once, grouped, with no empty group', () => {
    const sections = stickerSections();
    const all = sections.flatMap((s) => s.kinds);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBeGreaterThan(90);
    for (const kind of all) expect(APPROVED_POI_STICKERS).toContain(kind);
    expect(sections.every((s) => s.kinds.length > 0)).toBe(true);
    expect(sections[0].label).toBe('식당');
  });
});

describe('startSticker', () => {
  it('starts on the place’s kind, then its pin’s, else a building', () => {
    expect(startSticker({ ...place, kind: 'cafe' })).toBe('cafe');
    expect(startSticker(place, { ...place, kind: 'bakery' })).toBe('bakery');
    expect(startSticker(place)).toBe('building');
  });
});

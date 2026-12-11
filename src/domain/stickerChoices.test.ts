import { describe, expect, it } from 'vitest';
import { APPROVED_POI_STICKERS } from './poiStickerKinds';
import { stickerBounds } from './poiAppearance';
import { fitSticker, startSticker, stickerSections } from './stickerChoices';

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
    expect(all.length).toBe(APPROVED_POI_STICKERS.length);
    expect(sections.map((s) => s.label)).not.toContain('화장실');
    expect(sections.find((s) => s.label === '교통')?.kinds).toContain('parking');
    for (const s of sections) expect(s.kinds).toContain(s.cover);
  });
});

describe('startSticker', () => {
  it('starts on the place’s kind, then its pin’s, else a building', () => {
    expect(startSticker({ ...place, kind: 'cafe' })).toBe('cafe');
    expect(startSticker(place, { ...place, kind: 'bakery' })).toBe('bakery');
    expect(startSticker(place)).toBe('building');
  });
});

describe('fitSticker', () => {
  it('keeps every sticker inside its cell, centred', () => {
    for (const kind of stickerSections().flatMap((s) => s.kinds)) {
      const fit = fitSticker(kind);
      const [l, t, r, b] = stickerBounds(kind);
      const shrink = Math.min(1, (48 * 0.86) / Math.max(r - l, b - t));
      // The outline, shrunk and moved, as shares of the cell around its centre.
      const box = [l, t, r, b].map((v) => (v / 48) * shrink);
      expect(box[0] + fit.x).toBeGreaterThanOrEqual(-0.5);
      expect(box[2] + fit.x).toBeLessThanOrEqual(0.5);
      expect(box[1] + fit.y).toBeGreaterThanOrEqual(-0.5);
      expect(box[3] + fit.y).toBeLessThanOrEqual(0.5);
      expect(Math.abs((box[0] + box[2]) / 2 + fit.x)).toBeLessThan(1e-9);
    }
  });
});

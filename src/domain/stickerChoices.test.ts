import { describe, expect, it } from 'vitest';
import { APPROVED_POI_STICKERS } from './poiStickerKinds';
import { stickerBounds } from './poiAppearance';
import { readFileSync } from 'node:fs';
import { arrangeSections, fitSticker, formatStickerGroups, readStickerGroups, shownSections, startSticker, stickerSections, type StickerSection } from './stickerChoices';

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

describe('readStickerGroups', () => {
  it('reads the app’s file back to the same text', () => {
    const text = readFileSync('src/domain/stickerGroups.json', 'utf8');
    expect(formatStickerGroups(readStickerGroups(JSON.parse(text)))).toBe(text);
  });

  it('drops unknown and repeated stickers and empty groups, fixes the cover, and puts the rest in 기타', () => {
    const sections = readStickerGroups({
      groups: [
        { label: ' 맛집 ', cover: 'nope', kinds: ['meat', 'nope', 'meat'] },
        { label: '또', cover: 'meat', kinds: ['meat'] },
        { label: '', cover: 'cafe', kinds: ['cafe'] },
        'junk',
      ],
    });
    expect(sections[0]).toEqual({ label: '맛집', cover: 'meat', kinds: ['meat'] });
    expect(sections).toHaveLength(2);
    expect(sections[1].label).toBe('기타');
    expect(sections[1].kinds).toHaveLength(APPROVED_POI_STICKERS.length - 1);
    expect(readStickerGroups(null)[0].kinds).toHaveLength(APPROVED_POI_STICKERS.length);
  });
});

describe('arranging the groups', () => {
  const sections = [
    { label: 'A', cover: 'cafe', kinds: ['cafe'] },
    { label: 'B', cover: 'meat', kinds: ['meat'] },
    { label: 'C', cover: 'park', kinds: ['park'] },
  ] as StickerSection[];

  it('puts the ordered groups first, the rest after in file order', () => {
    expect(arrangeSections(sections, ['C', 'gone']).map((s) => s.label)).toEqual(['C', 'A', 'B']);
  });

  it('leaves hidden groups out, but never all of them', () => {
    expect(shownSections(sections, { order: ['B'], hidden: ['A'] }).map((s) => s.label)).toEqual(['B', 'C']);
    expect(shownSections(sections, { order: [], hidden: ['A', 'B', 'C'] }).map((s) => s.label)).toEqual(['A']);
  });
});

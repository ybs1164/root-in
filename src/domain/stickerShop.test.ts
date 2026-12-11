import { describe, expect, it } from 'vitest';
import { acquirePack, DEFAULT_PACKS, ownedThemes, ownsPack, saleThemes, PLACE_SETS, shopThemes, shownThemes, toggleHidden, trendingThemes, TRENDING_COUNT } from './stickerShop';
import type { StickerSheet } from './stickerSheets';

const sheet = (id: string, name: string, n: number, label?: string): StickerSheet =>
  ({
    id,
    name,
    label,
    color: '#a3c46f',
    ink: '#3e5329',
    motif: 'dots',
    nameStyle: 'plain',
    slots: Array.from({ length: n }, (_, i) => ({ stickerId: `s${i}`, x: 0.5, y: 0.5, size: 0.2, rotate: 0 })),
  }) as StickerSheet;

describe('sticker shop', () => {
  it('groups packs into themes with their label and sticker count', () => {
    const themes = shopThemes([sheet('a', 'matcha', 3, '말차'), sheet('b', 'pixel', 2), sheet('c', 'matcha', 4)]);
    expect(themes.map((t) => [t.name, t.label, t.packs.length, t.count])).toEqual([
      ['matcha', 'matcha', 2, 7],
      ['pixel', 'pixel', 1, 2],
    ]);
  });

  it('hides switched-off themes but never all of them', () => {
    const themes = [{ name: 'a' }, { name: 'b' }];
    expect(shownThemes(themes, ['a'])).toEqual([{ name: 'b' }]);
    expect(shownThemes(themes, ['a', 'b'])).toEqual(themes);
  });

  it('refuses to switch off the last theme still on', () => {
    expect(toggleHidden([], 'a', ['a', 'b'])).toEqual(['a']);
    expect(toggleHidden(['a'], 'b', ['a', 'b'])).toEqual(['a']);
    expect(toggleHidden(['a'], 'a', ['a', 'b'])).toEqual([]);
  });

  it('ranks at most a few themes under 지금 뜨는 스티커', () => {
    expect(trendingThemes([1, 2, 3, 4, 5, 6, 7])).toHaveLength(TRENDING_COUNT);
    expect(trendingThemes([1, 2])).toEqual([1, 2]);
  });

  it('starts with the default themes and sells the rest', () => {
    const themes = ['matcha', 'banana', 'strawberry', 'choco', 'DOODLE', 'PASTEL', 'PIXEL'].map((name) => ({ name }));
    expect(DEFAULT_PACKS).toEqual(['matcha', 'banana', 'strawberry', 'choco', 'DOODLE']);
    expect(saleThemes(themes).map((t) => t.name)).toEqual(['PASTEL', 'PIXEL']);
    expect(ownedThemes(themes, []).map((t) => t.name)).toEqual(['matcha', 'banana', 'strawberry', 'choco', 'DOODLE']);
    expect(ownedThemes(themes, ['PIXEL']).map((t) => t.name)).toContain('PIXEL');
    expect(ownsPack('PASTEL', [])).toBe(false);
  });

  it('getting a theme twice keeps it once', () => {
    expect(acquirePack(acquirePack([], 'PIXEL'), 'PIXEL')).toEqual(['PIXEL']);
  });

  it('with none of the themes mine (custom packs), all show', () => {
    expect(ownedThemes([{ name: 'x' }], [])).toEqual([{ name: 'x' }]);
  });

  it('the base place set holds every approved place sticker', () => {
    expect(PLACE_SETS[0].kinds.length).toBeGreaterThan(50);
  });
});

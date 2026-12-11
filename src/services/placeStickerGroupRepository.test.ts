import { beforeEach, describe, expect, it } from 'vitest';
import { loadStickerGroupPrefs, saveStickerGroupPrefs } from './placeStickerGroupRepository';

describe('placeStickerGroupRepository', () => {
  beforeEach(() => window.localStorage.clear());

  it('keeps the order and the hidden groups', () => {
    saveStickerGroupPrefs({ order: ['자연', '식당', '자연'], hidden: ['교통'] });
    expect(loadStickerGroupPrefs()).toEqual({ order: ['자연', '식당'], hidden: ['교통'] });
  });

  it('reads broken data as nothing arranged', () => {
    window.localStorage.setItem('goodroot:place-sticker-groups:v1', JSON.stringify({ order: 'x', hidden: [3, ''] }));
    expect(loadStickerGroupPrefs()).toEqual({ order: [], hidden: [] });
    window.localStorage.setItem('goodroot:place-sticker-groups:v1', 'null');
    expect(loadStickerGroupPrefs()).toEqual({ order: [], hidden: [] });
  });
});

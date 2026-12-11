import { beforeEach, describe, expect, it } from 'vitest';
import { loadStickerFavorites, saveStickerFavorites } from './placeStickerFavoriteRepository';

describe('placeStickerFavoriteRepository', () => {
  beforeEach(() => window.localStorage.clear());

  it('keeps starred stickers in order, once each', () => {
    saveStickerFavorites(['cafe', 'meat', 'cafe']);
    expect(loadStickerFavorites()).toEqual(['cafe', 'meat']);
  });

  it('drops unknown kinds and broken data', () => {
    window.localStorage.setItem('goodroot:place-sticker-favorites:v1', JSON.stringify(['cafe', 'nope', 3]));
    expect(loadStickerFavorites()).toEqual(['cafe']);
    window.localStorage.setItem('goodroot:place-sticker-favorites:v1', '{');
    expect(loadStickerFavorites()).toEqual([]);
  });
});

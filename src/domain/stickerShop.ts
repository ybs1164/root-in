import { APPROVED_POI_STICKERS } from './poiStickerKinds';
import { packGroups, type StickerSheet } from './stickerSheets';

/**
 * The sticker shop sells two things: sticker packs (to decorate days, photos
 * and the group board) and place sticker sets (the pictures places wear on
 * the map and the group islands). Everyone starts with a few pack themes
 * (`DEFAULT_PACKS`); the rest are on sale in the shop — free for now, so
 * '구매' just adds the theme to mine. The only place set is the one in use.
 */

/** The pack themes everyone has from the start (pack names in stickerPacks.json). */
export const DEFAULT_PACKS: readonly string[] = ['matcha', 'banana', 'strawberry', 'choco', 'DOODLE'];

export const isDefaultPack = (name: string): boolean => DEFAULT_PACKS.includes(name);

/** Mine: the default themes and those I got from the shop. */
export const ownsPack = (name: string, acquired: readonly string[]): boolean => isDefaultPack(name) || acquired.includes(name);

/** The themes I have, in their own order. With none at all (custom packs), every theme. */
export function ownedThemes<T extends { name: string }>(themes: readonly T[], acquired: readonly string[]): T[] {
  const mine = themes.filter((t) => ownsPack(t.name, acquired));
  return mine.length ? mine : [...themes];
}

/** The themes the shop sells: all but the defaults. */
export function saleThemes<T extends { name: string }>(themes: readonly T[]): T[] {
  return themes.filter((t) => !isDefaultPack(t.name));
}

/** Getting a theme from the shop (again is a no-op). */
export function acquirePack(acquired: readonly string[], name: string): string[] {
  return acquired.includes(name) ? [...acquired] : [...acquired, name];
}

/** One theme of packs as the shop shows it. */
export interface ShopTheme {
  name: string;
  /** What the shop calls it: the theme's own name (pack labels carry numbers and aren't kept per theme). */
  label: string;
  color: string;
  packs: StickerSheet[];
  /** Stickers across all its packs. */
  count: number;
}

export function shopThemes(sheets: StickerSheet[]): ShopTheme[] {
  return packGroups(sheets).map((g) => {
    const packs = g.packs.map((p) => p.sheet);
    return {
      name: g.name,
      label: g.name,
      color: g.color,
      packs,
      count: packs.reduce((n, p) => n + p.slots.length, 0),
    };
  });
}

/** How many themes '지금 뜨는 스티커' ranks. */
export const TRENDING_COUNT = 5;

/**
 * The themes ranked under '지금 뜨는 스티커'. Nothing is sold or counted yet,
 * so for now it is the shop's own order; swap in real popularity once there is some.
 */
export function trendingThemes<T>(themes: readonly T[]): T[] {
  return themes.slice(0, TRENDING_COUNT);
}

/** A place sticker set: one picture per place kind, all in one style. */
export interface PlaceSet {
  id: string;
  name: string;
  kinds: readonly string[];
}

export const PLACE_SETS: readonly PlaceSet[] = [{ id: 'base', name: '기본 장소', kinds: APPROVED_POI_STICKERS }];

/** The set the map wears (only one exists so far). */
export const PLACE_SET_IN_USE = PLACE_SETS[0].id;

/** A few kinds that stand for a set on its tile and card. */
export const PLACE_SET_FACES = ['cafe', 'bakery', 'park', 'restaurant', 'convenience', 'library'] as const;

/**
 * The themes the sticker tool shows: those I didn't switch off in 내 스티커함.
 * Never none — with every theme off, they all show (the tool would be empty).
 */
export function shownThemes<T extends { name: string }>(themes: readonly T[], hidden: readonly string[]): T[] {
  const shown = themes.filter((t) => !hidden.includes(t.name));
  return shown.length ? shown : [...themes];
}

/** Switching a theme off is refused when it is the last one still on. */
export function toggleHidden(hidden: readonly string[], name: string, all: readonly string[]): string[] {
  if (hidden.includes(name)) return hidden.filter((n) => n !== name);
  const next = [...hidden, name];
  return all.every((n) => next.includes(n)) ? [...hidden] : next;
}

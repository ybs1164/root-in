import { isPlaceKind, type PlaceKind } from '../domain/placeKinds';

const FAVORITES_KEY = 'goodroot:place-sticker-favorites:v1';

/**
 * 스티커 선택's 즐겨찾기: the place stickers I starred, in the order starred.
 * Only on this phone — never synced. Unknown kinds (a sticker since dropped)
 * are left out when read.
 */
export function loadStickerFavorites(): PlaceKind[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(FAVORITES_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? [...new Set(raw.filter(isPlaceKind))] : [];
  } catch {
    return [];
  }
}

export function saveStickerFavorites(kinds: readonly PlaceKind[]): void {
  try {
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify([...new Set(kinds)]));
  } catch {
    // Full or blocked storage: the star lasts until the app closes.
  }
}

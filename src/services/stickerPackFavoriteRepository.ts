const FAVORITES_KEY = 'goodroot:sticker-pack-favorites:v1';
const MAX_PACKS = 200;

/** The single sticker packs (pack ids) starred in the sticker tool, on this phone only. */
export function loadFavoritePacks(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((n): n is string => typeof n === 'string' && n.length > 0 && n.length <= 80).slice(0, MAX_PACKS);
  } catch {
    return [];
  }
}

export function saveFavoritePacks(ids: readonly string[]): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(ids.slice(0, MAX_PACKS)));
  } catch {
    // Private mode or full storage: the stars just aren't kept.
  }
}

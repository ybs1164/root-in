const OWNED_KEY = 'goodroot:sticker-packs-owned:v1';
const MAX_THEMES = 100;

/** The sticker themes (pack names) I got from the shop, beyond the defaults — on this phone only. */
export function loadAcquiredPacks(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(OWNED_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((n): n is string => typeof n === 'string' && n.length > 0 && n.length <= 40).slice(0, MAX_THEMES);
  } catch {
    return [];
  }
}

export function saveAcquiredPacks(names: readonly string[]): void {
  try {
    localStorage.setItem(OWNED_KEY, JSON.stringify(names.slice(0, MAX_THEMES)));
  } catch {
    // Private mode or full storage: what I got just is not kept.
  }
}

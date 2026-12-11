const HIDDEN_KEY = 'goodroot:sticker-pack-hidden:v1';
const MAX_THEMES = 100;

/** The sticker themes (pack names) switched off in 내 스티커함, on this phone only. */
export function loadHiddenPacks(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((n): n is string => typeof n === 'string' && n.length > 0 && n.length <= 40).slice(0, MAX_THEMES);
  } catch {
    return [];
  }
}

export function saveHiddenPacks(names: readonly string[]): void {
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(names.slice(0, MAX_THEMES)));
  } catch {
    // Private mode or full storage: the switches just aren't kept.
  }
}

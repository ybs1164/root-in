import { STICKER_GROUP_LABEL_MAX } from '../domain/stickerChoices';

const GROUPS_KEY = 'goodroot:place-sticker-groups:v1';

/**
 * How I arranged the place sticker groups in 내 스티커함: their order and the
 * ones hidden, by label — and the groups I got from the shop (`owned`).
 */
export interface StickerGroupPrefs {
  order: string[];
  hidden: string[];
  owned: string[];
}

const labels = (raw: unknown): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((l): l is string => typeof l === 'string' && l.length > 0 && l.length <= STICKER_GROUP_LABEL_MAX))] : [];

/** Only on this phone — never synced. Labels no longer in the app are left in and simply match nothing. */
export function loadStickerGroupPrefs(): StickerGroupPrefs {
  try {
    const raw = JSON.parse(window.localStorage.getItem(GROUPS_KEY) ?? '{}') as { order?: unknown; hidden?: unknown; owned?: unknown } | null;
    return { order: labels(raw?.order), hidden: labels(raw?.hidden), owned: labels(raw?.owned) };
  } catch {
    return { order: [], hidden: [], owned: [] };
  }
}

export function saveStickerGroupPrefs(prefs: StickerGroupPrefs): void {
  try {
    window.localStorage.setItem(GROUPS_KEY, JSON.stringify({ order: [...new Set(prefs.order)], hidden: [...new Set(prefs.hidden)], owned: [...new Set(prefs.owned)] }));
  } catch {
    // Full or blocked storage: the change lasts until the app closes.
  }
}

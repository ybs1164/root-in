const LAST_KEY = 'goodroot:sticker-pack-last:v1';

/** The pack (its id) a sticker was last taken from, on this phone: the tool opens on it. */
export function loadLastPack(): string | null {
  try {
    const raw = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null');
    return typeof raw === 'string' && raw.length > 0 && raw.length <= 80 ? raw : null;
  } catch {
    return null;
  }
}

export function saveLastPack(id: string): void {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(id));
  } catch {
    // Private mode or full storage: the tool just opens on its list.
  }
}

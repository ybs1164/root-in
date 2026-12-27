import { archiveAvailable, changeArchive, clearArchive, readArchive, type ArchivedPhoto } from './pingPhotoArchive';

/**
 * Photos taken on TODAY, stacked on their ping (every shot taken there, oldest
 * first), as small square JPEG data URLs. Kept on this phone only: they're
 * never synced or put in a link, so a photo of where you are doesn't leave the
 * phone.
 */
const PHOTOS_KEY = 'goodroot:ping-photos:v2';
/** v1 kept one photo per ping (ping id → data URL); read once into v2. */
const OLD_KEY = 'goodroot:ping-photos:v1';

/**
 * How many localStorage holds (counting every photo), so they can't fill it
 * up: past this the oldest move to the archive (`pingPhotoArchive`,
 * IndexedDB) — or are dropped where there is none.
 */
export const MAX_PING_PHOTOS = 120;
/** A ping's photo: a square this many px across, small enough to keep a hundred in localStorage. */
export const PING_PHOTO_PX = 240;

/** One photo on a ping. */
export interface PingPhoto {
  /**
   * Its own id, the key of its ★ and comments (`ping:<id>`). A v1 photo keeps
   * its ping's id, so what was starred or said on it stays with it.
   */
  id: string;
  src: string;
  /** When it was taken (ISO); none on a v1 photo (its ping's time). */
  at?: string;
}

/** Ping id → its photos, oldest first. */
export type PingPhotos = Record<string, PingPhoto[]>;

const isPhoto = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('data:image/jpeg;base64,') && value.length < 200_000;

const readEntry = (raw: unknown): PingPhoto | null => {
  if (!raw || typeof raw !== 'object') return null;
  const { id, src, at } = raw as Record<string, unknown>;
  if (typeof id !== 'string' || !id || id.length > 80 || !isPhoto(src)) return null;
  return typeof at === 'string' && at.length <= 40 ? { id, src, at } : { id, src };
};

function readStore(): PingPhotos {
  const stored = window.localStorage.getItem(PHOTOS_KEY);
  if (stored !== null) {
    const raw = JSON.parse(stored) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw)
        .filter(([id, list]) => id.length <= 64 && Array.isArray(list))
        .map(([id, list]) => [id, (list as unknown[]).map(readEntry).filter((p): p is PingPhoto => p !== null)] as const)
        .filter(([, list]) => list.length > 0),
    );
  }
  const old = JSON.parse(window.localStorage.getItem(OLD_KEY) ?? '{}') as unknown;
  if (!old || typeof old !== 'object' || Array.isArray(old)) return {};
  return Object.fromEntries(
    Object.entries(old)
      .filter(([id, photo]) => id.length <= 64 && isPhoto(photo))
      .map(([id, photo]) => [id, [{ id, src: photo as string }]]),
  );
}

/** The archived ones, read into memory once the app is up so reading stays synchronous. */
let archived = new Map<string, ArchivedPhoto>();
/** Taken away before the archive was read: not to come back with it. */
const gone = new Set<string>();

const byTime = (a: PingPhoto, b: PingPhoto) => ((a.at ?? '') < (b.at ?? '') ? -1 : (a.at ?? '') > (b.at ?? '') ? 1 : 0);

export function loadPingPhotos(): PingPhotos {
  let local: PingPhotos = {};
  try {
    local = readStore();
  } catch {
    // Unreadable: only the archived ones, if any.
  }
  if (!archived.size) return local;
  const here = new Set(Object.values(local).flatMap((list) => list.map((p) => p.id)));
  const old: PingPhotos = {};
  for (const { id, pingId, src, at } of archived.values()) {
    if (!here.has(id)) (old[pingId] ??= []).push(at ? { id, src, at } : { id, src });
  }
  // The archive's pings first: `write` keeps the last ones in localStorage.
  const merged: PingPhotos = {};
  for (const [id, list] of Object.entries(old)) if (!local[id]) merged[id] = list.sort(byTime);
  for (const [id, list] of Object.entries(local)) merged[id] = old[id] ? [...old[id], ...list].sort(byTime) : list;
  return merged;
}

const listeners = new Set<() => void>();

export function onPingPhotosChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The newest `room` photos in one, the rest (oldest first) in the other. */
function split(photos: PingPhotos, room: number): { kept: PingPhotos; rest: ArchivedPhoto[] } {
  // The oldest photos go first past the limit (the ping just shot is last).
  let extra = Object.values(photos).reduce((n, list) => n + list.length, 0) - room;
  const kept: [string, PingPhoto[]][] = [];
  const rest: ArchivedPhoto[] = [];
  for (const [pingId, list] of Object.entries(photos)) {
    const drop = Math.min(Math.max(extra, 0), list.length);
    extra -= drop;
    rest.push(...list.slice(0, drop).map((photo) => ({ ...photo, pingId })));
    if (list.length > drop) kept.push([pingId, list.slice(drop)]);
  }
  return { kept: Object.fromEntries(kept), rest };
}

function write(photos: PingPhotos): boolean {
  let room = MAX_PING_PHOTOS;
  for (;;) {
    const { kept, rest } = split(photos, room);
    try {
      window.localStorage.setItem(PHOTOS_KEY, JSON.stringify(kept));
      window.localStorage.removeItem(OLD_KEY);
    } catch {
      // Storage full: with an archive, fewer stay here; without, only this photo is lost.
      if (!archiveAvailable() || room < 1) return false;
      room = Math.floor(room / 2);
      continue;
    }
    if (archiveAvailable()) {
      const next = new Map(rest.map((photo) => [photo.id, photo]));
      const alive = new Set(Object.values(photos).flatMap((list) => list.map((p) => p.id)));
      const removed = [...archived.keys()].filter((id) => !next.has(id));
      removed.filter((id) => !alive.has(id)).forEach((id) => gone.add(id));
      void changeArchive(rest.filter((photo) => !archived.has(photo.id)), removed);
      archived = next;
    }
    listeners.forEach((listener) => listener());
    return true;
  }
}

/** Reads the archived photos in, once the app starts; the screens showing photos then draw again. */
export async function openPingPhotoArchive(): Promise<void> {
  const photos = (await readArchive()).flatMap((raw): [string, ArchivedPhoto][] => {
    const entry = readEntry(raw);
    const pingId = (raw as { pingId?: unknown } | null)?.pingId;
    return entry && typeof pingId === 'string' && pingId.length <= 64 && !gone.has(entry.id) ? [[entry.id, { ...entry, pingId }]] : [];
  });
  if (!photos.length) return;
  archived = new Map([...photos, ...archived]);
  listeners.forEach((listener) => listener());
}

/** 탈퇴: the archived photos go with the app's keys. */
export function clearPingPhotoArchive(): Promise<void> {
  archived = new Map();
  return clearArchive();
}

/**
 * Stacks a photo on a ping (on top of those it has). Photos of pings that
 * are gone (taken out of their day, or their pin deleted) are dropped on the way.
 */
export function savePingPhoto(pingId: string, photo: string, alive: ReadonlySet<string>, at: Date = new Date()): void {
  savePingPhotos([{ pingId, src: photo, at }], alive);
}

/** The same for several at once (an upload), written once. One already on its ping (added before) isn't stacked twice. */
export function savePingPhotos(photos: readonly { pingId: string; src: string; at: Date }[], alive: ReadonlySet<string>): void {
  const all = new Map(Object.entries(loadPingPhotos()));
  let added = false;
  for (const { pingId, src, at } of photos) {
    if (!isPhoto(src)) continue;
    const had = all.get(pingId) ?? [];
    const time = at.toISOString();
    if (had.some((p) => p.src === src && p.at === time)) continue;
    // The ping's id plus when: unique enough on one phone, and short.
    let id = had.length ? `${pingId}~${at.getTime().toString(36)}` : pingId;
    if (had.some((p) => p.id === id)) id = `${id}-${had.length}`;
    // Last, so it's the newest kept.
    all.delete(pingId);
    all.set(pingId, [...had, { id, src, at: time }].sort(byTime));
    added = true;
  }
  if (!added) return;
  const pinged = new Set(photos.map((p) => p.pingId));
  write(Object.fromEntries([...all].filter(([id]) => alive.has(id) || pinged.has(id))));
}

/** Takes one photo off its ping's stack (the ping itself stays). */
export function deletePingPhoto(photoId: string): void {
  const all = loadPingPhotos();
  const next = Object.fromEntries(
    Object.entries(all)
      .map(([id, list]) => [id, list.filter((p) => p.id !== photoId)] as const)
      .filter(([, list]) => list.length > 0),
  );
  write(next);
}

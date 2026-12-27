/**
 * TODAY's photos past what localStorage can hold (an upload brings many at
 * once): the older ones, in IndexedDB on this phone only, like the rest.
 * `pingPhotoRepository` is the only one to use it. Without IndexedDB (tests,
 * a locked-down browser) nothing is kept here and `available` is false.
 */
export interface ArchivedPhoto {
  id: string;
  pingId: string;
  src: string;
  at?: string;
}

const DB = 'goodroot:ping-photo-archive:v1';
const STORE = 'photos';

let opening: Promise<IDBDatabase | null> | null = null;

export const archiveAvailable = (): boolean => typeof indexedDB !== 'undefined';

function open(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    if (!archiveAvailable()) return resolve(null);
    try {
      const ask = indexedDB.open(DB, 1);
      ask.onupgradeneeded = () => ask.result.createObjectStore(STORE, { keyPath: 'id' });
      ask.onsuccess = () => resolve(ask.result);
      ask.onerror = () => resolve(null);
      ask.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

/** Everything kept, unchecked; [] when it can't be read. */
export async function readArchive(): Promise<unknown[]> {
  const db = await open();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const ask = db.transaction(STORE).objectStore(STORE).getAll();
      ask.onsuccess = () => resolve(ask.result as unknown[]);
      ask.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

/** Puts and removes in one go; never rejects. */
export async function changeArchive(put: readonly ArchivedPhoto[], remove: readonly string[]): Promise<void> {
  if (!put.length && !remove.length) return;
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const work = db.transaction(STORE, 'readwrite');
      work.oncomplete = work.onerror = work.onabort = () => resolve();
      const store = work.objectStore(STORE);
      remove.forEach((id) => store.delete(id));
      put.forEach((photo) => store.put(photo));
    } catch {
      resolve();
    }
  });
}

/** 탈퇴: everything goes. */
export async function clearArchive(): Promise<void> {
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const work = db.transaction(STORE, 'readwrite');
      work.oncomplete = work.onerror = work.onabort = () => resolve();
      work.objectStore(STORE).clear();
    } catch {
      resolve();
    }
  });
}

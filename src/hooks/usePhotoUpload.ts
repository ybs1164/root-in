import { useRef, useState } from 'react';
import { dateKey } from '../domain/diary';
import { inKorea } from '../services/pinShareService';
import { readPhotoInfo } from '../domain/photoExif';
import { isPlaced, photoPlace, photoSpots, takenAt, uploadTotals, type PlacedPhoto, type UploadPhoto } from '../domain/photoUpload';
import { isExcluded, type ExcludedPlace } from '../domain/privacy';
import { firstSticker } from '../domain/stickerChoices';
import { dayPingOfPlace } from '../domain/visitedPlaces';
import { blobToDataUrl, squarePhoto } from '../lib/squarePhoto';
import { photoPickService, type PhotoPickService, type PickedPhoto } from '../services/photoPickService';
import { PING_PHOTO_PX, savePingPhotos } from '../services/pingPhotoRepository';
import { addPingKind, loadPings, recordPing, recordPlacePing, todayPingOfPin } from '../services/pingRepository';
import { loadStickerGroupPrefs } from '../services/placeStickerGroupRepository';
import { UNNAMED_SPOT, type PlaceSearchService } from '../services/placeSearch/placeSearchService';
import type { PlaceKind } from '../domain/placeKinds';
import type { PlaceRef } from '../types/course';
import type { Pin } from '../types/pin';

/** A photo a group gets: as big as the camera's. */
const GROUP_PHOTO_PX = 1080;
/** Files opened at once: each holds a full-size picture in memory meanwhile. */
const READING_AT_ONCE = 2;
const NAMING_AT_ONCE = 4;
const SENDING_AT_ONCE = 2;
/** A name that takes longer than this isn't waited for: the spot goes without. */
const NAME_WAIT_MS = 6000;
/** The finished counts stay up this long before the review opens. */
const READ_PAUSE_MS = 500;

export interface UploadShot extends UploadPhoto {
  /** The small square shown here and kept on TODAY. */
  small: string;
  /** What a group gets. */
  big: Blob;
  /** The place its coordinates stood for, offered again when it's changed. */
  readPlace: PlaceRef | null;
}

export interface ReadingPhoto {
  id: string;
  /** Null until it's been opened. */
  small: string | null;
  /** Both its time and its place were in the file. */
  read: boolean;
}

interface PhotoUpload {
  excluded: ExcludedPlace[];
  searchService: PlaceSearchService | null;
  pins: Pin[];
  sendPhoto: (groupIds: string[], ping: { day: string; at: string; center: [number, number]; name: string; kind?: PlaceKind }, photo: string) => Promise<number>;
  /** Something reached the groups: they (and any day on screen) are worth reading again. */
  onSent: () => void;
  notify: (text: string) => void;
  picker?: PhotoPickService;
}

/** `work` over every item, at most `n` at a time. */
async function each<T>(items: readonly T[], n: number, work: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        await work(items[i], i);
      }
    }),
  );
}

const within = <T,>(ask: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([ask, new Promise<null>((resolve) => window.setTimeout(() => resolve(null), ms))]);

/**
 * 사진 추가: photos picked from the phone's album, each read for when and
 * where it was taken, laid out by day for a look over (`PhotoUploadScreen`),
 * and only then added: a ping with its photo on the day it was taken, and to
 * the groups picked. Nothing is saved before that.
 */
export function usePhotoUpload({ excluded, searchService, pins, sendPhoto, onSent, notify, picker = photoPickService }: PhotoUpload) {
  const [step, setStep] = useState<'reading' | 'review' | null>(null);
  const [reading, setReading] = useState<ReadingPhoto[]>([]);
  const [photos, setPhotos] = useState<UploadShot[]>([]);
  /** Files that weren't pictures this phone can open. */
  const [unopened, setUnopened] = useState(0);
  const [groupId, setGroupId] = useState<string | null>(null);
  /** 업로드를 그만둘까요? is up. */
  const [leaving, setLeaving] = useState(false);
  /** Bumped on every start and close: work still out for an older one lands nowhere. */
  const turn = useRef(0);
  const picking = useRef(false);
  /** Already on TODAY (a retry only sends to the groups), and which photos each group round got through. */
  const added = useRef(false);
  const sent = useRef(new Set<string>());

  const close = () => {
    turn.current += 1;
    setStep(null);
    setReading([]);
    setPhotos([]);
    setLeaving(false);
  };

  /** A place as it will be saved: with the sticker it wears on the map. */
  const dressed = (place: PlaceRef): PlaceRef => {
    if (place.kind) return place;
    const kind = firstSticker(place, pins.find((pin) => pin.place.id === place.id)?.place, loadStickerGroupPrefs().hidden);
    return kind ? { ...place, kind } : place;
  };

  const read = async (picked: PickedPhoto[], mine: number) => {
    const today = dateKey();
    const now = new Date();
    const latest = now.getHours() * 60 + now.getMinutes() + 1;
    const shots: (UploadShot | null)[] = picked.map(() => null);
    await each(picked, READING_AT_ONCE, async (file, i) => {
      if (mine !== turn.current) return;
      const blobs = await file.open();
      if (!blobs || mine !== turn.current) return;
      const [info, square] = await Promise.all([
        blobs.original
          .arrayBuffer()
          .then((buffer) => readPhotoInfo(new Uint8Array(buffer)))
          .catch(() => readPhotoInfo(new Uint8Array())),
        squarePhoto(blobs.shown, PING_PHOTO_PX, GROUP_PHOTO_PX),
      ]);
      if (!square || mine !== turn.current) return;
      // A clock set in the future says nothing; a place abroad isn't on the map.
      const taken = info.taken && (info.taken.day < today || (info.taken.day === today && info.taken.minutes <= latest)) ? info.taken : null;
      const own = info.center && inKorea(info.center) ? info.center : null;
      const id = `photo-${i}`;
      shots[i] = { id, day: taken?.day ?? null, minutes: taken?.minutes ?? null, place: null, readPlace: null, own, ...square };
      setReading((list) => list.map((p) => (p.id === id ? { id, small: square.small, read: !!taken && !!own } : p)));
    });
    if (mine !== turn.current) return;
    const opened = shots.filter((s): s is UploadShot => !!s);
    if (!opened.length) {
      close();
      return notify('고른 사진을 열 수 없어요.');
    }

    // Each spot named once, however many photos were taken there.
    const located = opened.filter((s) => s.own);
    const pings = loadPings();
    await each(photoSpots(located.map((s) => s.own as [number, number])), NAMING_AT_ONCE, async ({ center, of }) => {
      // Near a 제외 주소 nothing is asked of anyone: the coordinates stay here.
      const named = searchService && !isExcluded({ center }, excluded) ? await within(searchService.reverse(center), NAME_WAIT_MS) : null;
      const place = dressed(photoPlace(center, named && named.name !== UNNAMED_SPOT ? named : null, pins, excluded, pings));
      of.forEach((i) => (located[i].place = located[i].readPlace = place));
    });
    await new Promise((resolve) => window.setTimeout(resolve, READ_PAUSE_MS));
    if (mine !== turn.current) return;
    setUnopened(picked.length - opened.length);
    setPhotos(opened);
    setStep('review');
  };

  /** Opens the phone's picker; `group` is the group whose map it was opened from (picked to send to, to start with). */
  const openFrom = async (group: string | null) => {
    if (picking.current) return;
    picking.current = true;
    const picked = await picker.pick();
    picking.current = false;
    if (!picked.length) return;
    const mine = ++turn.current;
    added.current = false;
    sent.current = new Set();
    setGroupId(group);
    setLeaving(false);
    setUnopened(0);
    setPhotos([]);
    setReading(picked.map((_, i) => ({ id: `photo-${i}`, small: null, read: false })));
    setStep('reading');
    await read(picked, mine);
  };

  /** Each placed photo onto the day it was taken: its place's ping that day (made if there's none yet), with the photo on it. */
  const addToDays = (list: PlacedPhoto<UploadShot>[]) => {
    const stacked: { pingId: string; src: string; at: Date }[] = [];
    for (const photo of list) {
      const at = takenAt(photo.day, photo.minutes);
      const pin = pins.find((p) => p.place.id === photo.place.id);
      let pingId = dayPingOfPlace(photo.day, pin?.place ?? photo.place, pin?.id ?? null, loadPings())?.id ?? null;
      if (!pingId) {
        const place = photo.place;
        if (pin) {
          recordPing({ id: pin.id, place: { ...pin.place, kind: place.kind ?? pin.place.kind } }, excluded, at);
          pingId = todayPingOfPin(pin.id, at);
        } else pingId = recordPlacePing(place, excluded, at);
      }
      if (!pingId) continue;
      if (photo.place.kind) addPingKind(pingId, photo.place.kind);
      stacked.push({ pingId, src: photo.small, at });
    }
    savePingPhotos(stacked, new Set(loadPings().map((p) => p.id)));
  };

  const doneText = () => {
    const total = uploadTotals(photos);
    return `사진 ${total.photos}장을 ${total.days}일, ${total.places}곳에 추가했어요`;
  };

  /**
   * 전송: every placed photo onto its day, then to the groups picked — not
   * the ones at a 제외 주소, which stay on this phone. What went wrong, or
   * null (the screen then closes). Asked again, only what didn't go is sent.
   */
  const add = async (groupIds: string[], onProgress: (done: number, of: number) => void): Promise<string | null> => {
    const placed = photos.filter((p): p is PlacedPhoto<UploadShot> => isPlaced(p)).sort((a, b) => takenAt(a.day, a.minutes).getTime() - takenAt(b.day, b.minutes).getTime());
    if (!placed.length) return '추가할 사진이 없어요.';
    if (!added.current) {
      addToDays(placed);
      added.current = true;
    }
    const jobs = placed.filter((p) => !isExcluded(p.place, excluded)).flatMap((photo) => {
      const to = groupIds.filter((id) => !sent.current.has(`${id} ${photo.id}`));
      return to.length ? [{ photo, to }] : [];
    });
    let done = 0;
    let failed = 0;
    if (jobs.length) onProgress(0, jobs.length);
    await each(jobs, SENDING_AT_ONCE, async ({ photo, to }) => {
      const { day, minutes, place } = photo;
      const data = await blobToDataUrl(photo.big).catch(() => null);
      const got = data ? await sendPhoto(to, { day, at: takenAt(day, minutes).toISOString(), center: place.center, name: place.name, ...(place.kind ? { kind: place.kind } : {}) }, data) : 0;
      if (got) to.forEach((id) => sent.current.add(`${id} ${photo.id}`));
      else failed += 1;
      onProgress(++done, jobs.length);
    });
    if (jobs.length > failed) onSent();
    if (failed) return `${failed}장을 그룹에 보내지 못했어요. 전송을 다시 누르면 남은 사진만 보내요.`;
    notify(doneText());
    close();
    return null;
  };

  return {
    step,
    reading,
    photos,
    unopened,
    groupId,
    leaving,
    openFrom,
    /** ‹, the phone's back button, a swipe: asks first — or, once TODAY has the photos, just closes. */
    askLeave: () => {
      if (!added.current) return setLeaving(true);
      notify(doneText());
      close();
    },
    stay: () => setLeaving(false),
    close,
    /** Whether TODAY already has them: what's laid out can't be changed any more. */
    isAdded: () => added.current,
    change: (ids: readonly string[], patch: Partial<Pick<UploadShot, 'day' | 'minutes' | 'place'>>) =>
      setPhotos((list) => list.map((p) => (ids.includes(p.id) ? { ...p, ...patch, ...(patch.place ? { place: dressed(patch.place) } : {}) } : p))),
    drop: (id: string) => {
      const left = photos.filter((p) => p.id !== id);
      if (left.length) setPhotos(left);
      else close();
    },
    add,
  };
}

export type PhotoUploadState = ReturnType<typeof usePhotoUpload>;

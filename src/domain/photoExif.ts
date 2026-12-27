/**
 * When and where a photo from the phone's album was taken, read out of the
 * file itself (its EXIF block). Never throws: a file with no EXIF, a broken
 * one, or one the phone stripped the location from just gives less.
 */
export interface PhotoInfo {
  /** The local date and clock the camera wrote (no time zone in it: where it was taken is where it's read). */
  taken: { day: string; minutes: number } | null;
  /** [lon, lat] */
  center: [number, number] | null;
}

const NOTHING: PhotoInfo = { taken: null, center: null };

const TAG = { date: 0x0132, exif: 0x8769, gps: 0x8825, original: 0x9003, digitized: 0x9004 } as const;
/** Bytes per value of each TIFF type. */
const SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

type Entry = { type: number; count: number; at: number };

/** One TIFF block (what EXIF is), starting at `start`. */
class Tiff {
  private constructor(
    private readonly view: DataView,
    private readonly start: number,
    private readonly little: boolean,
  ) {}

  static at(view: DataView, start: number): Tiff | null {
    if (start < 0 || start + 8 > view.byteLength) return null;
    const mark = view.getUint16(start);
    if (mark !== 0x4949 && mark !== 0x4d4d) return null;
    const little = mark === 0x4949;
    return view.getUint16(start + 2, little) === 42 ? new Tiff(view, start, little) : null;
  }

  first = () => this.table(this.view.getUint32(this.start + 4, this.little));

  table(offset: number): Map<number, Entry> {
    const out = new Map<number, Entry>();
    const at = this.start + offset;
    if (offset < 8 || at + 2 > this.view.byteLength) return out;
    const n = this.view.getUint16(at, this.little);
    for (let i = 0; i < n; i += 1) {
      const e = at + 2 + i * 12;
      if (e + 12 > this.view.byteLength) break;
      const type = this.view.getUint16(e + 2, this.little);
      const count = this.view.getUint32(e + 4, this.little);
      const bytes = (SIZE[type] ?? 0) * count;
      if (!bytes) continue;
      const value = bytes <= 4 ? e + 8 : this.start + this.view.getUint32(e + 8, this.little);
      if (value + bytes <= this.view.byteLength) out.set(this.view.getUint16(e, this.little), { type, count, at: value });
    }
    return out;
  }

  text(entry: Entry | undefined): string {
    if (!entry || entry.type !== 2) return '';
    let out = '';
    for (let i = 0; i < Math.min(entry.count, 64); i += 1) {
      const code = this.view.getUint8(entry.at + i);
      if (!code) break;
      out += String.fromCharCode(code);
    }
    return out;
  }

  pointer(entry: Entry | undefined): number {
    return entry && entry.type === 4 ? this.view.getUint32(entry.at, this.little) : 0;
  }

  /** Degrees, minutes and seconds as one number; NaN when there's none. */
  degrees(entry: Entry | undefined): number {
    if (!entry || entry.type !== 5 || entry.count < 1) return NaN;
    let sum = 0;
    for (let i = 0; i < Math.min(entry.count, 3); i += 1) {
      const over = this.view.getUint32(entry.at + i * 8 + 4, this.little);
      const up = this.view.getUint32(entry.at + i * 8, this.little);
      // Some phones write 0/0 for no seconds.
      if (over) sum += up / over / 60 ** i;
      else if (i === 0) return NaN;
    }
    return sum;
  }
}

/** `2026:12:27 11:42:08` as a day and minutes into it (seconds kept as a fraction, for the order). */
function readClock(text: string): PhotoInfo['taken'] {
  const m = /^(\d{4})[:\-/](\d{2})[:\-/](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(text);
  if (!m) return null;
  const [y, mo, d, h, min, s] = m.slice(1).map((v) => Number(v ?? 0));
  const date = new Date(y, mo - 1, d);
  if (y < 1990 || date.getMonth() !== mo - 1 || date.getDate() !== d || h > 23 || min > 59 || s > 59) return null;
  return { day: `${m[1]}-${m[2]}-${m[3]}`, minutes: h * 60 + min + s / 60 };
}

function readTiff(tiff: Tiff): PhotoInfo {
  const first = tiff.first();
  const exif = tiff.table(tiff.pointer(first.get(TAG.exif)));
  const gps = tiff.table(tiff.pointer(first.get(TAG.gps)));
  const taken = [exif.get(TAG.original), exif.get(TAG.digitized), first.get(TAG.date)].map((e) => readClock(tiff.text(e))).find(Boolean) ?? null;
  const lat = tiff.degrees(gps.get(2)) * (tiff.text(gps.get(1)).toUpperCase() === 'S' ? -1 : 1);
  const lon = tiff.degrees(gps.get(4)) * (tiff.text(gps.get(3)).toUpperCase() === 'W' ? -1 : 1);
  // 0,0 is what a camera with no fix (or a phone blanking the place) writes.
  const known = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
  return { taken, center: known ? [lon, lat] : null };
}

/** The EXIF of a JPEG: the APP1 segment before the picture itself. */
function jpegTiff(view: DataView): Tiff | null {
  let at = 2;
  while (at + 4 <= view.byteLength && view.getUint8(at) === 0xff) {
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return null;
    const length = view.getUint16(at + 2);
    if (marker === 0xe1 && at + 10 < view.byteLength && view.getUint32(at + 4) === 0x45786966) {
      const tiff = Tiff.at(view, at + 10);
      if (tiff) return tiff;
    }
    at += 2 + length;
  }
  return null;
}

/**
 * The EXIF of anything else (HEIC, WebP, PNG): the block is somewhere in the
 * file after its name, so look for the name followed by a TIFF header.
 */
function scanTiff(view: DataView, bytes: Uint8Array): Tiff | null {
  for (let i = bytes.indexOf(0x45), n = 0; i >= 0 && n < 2_000_000; i = bytes.indexOf(0x45, i + 1), n += 1) {
    const isExif = (bytes[i + 1] | 0x20) === 0x78 && (bytes[i + 2] | 0x20) === 0x69 && (bytes[i + 3] | 0x20) === 0x66;
    if (!isExif) continue;
    // "Exif" + 2 zeroes (HEIC), or a chunk's 4-byte length, with or without them (WebP).
    for (const skip of [6, 4, 8, 14]) {
      const tiff = Tiff.at(view, i + skip);
      if (tiff) return tiff;
    }
  }
  return null;
}

/** PNG names its chunk `eXIf`, which the scan's capital E misses. */
function pngTiff(view: DataView): Tiff | null {
  let at = 8;
  while (at + 12 <= view.byteLength) {
    const length = view.getUint32(at);
    if (view.getUint32(at + 4) === 0x65584966) return Tiff.at(view, at + 8);
    at += 12 + length;
  }
  return null;
}

export function readPhotoInfo(bytes: Uint8Array): PhotoInfo {
  try {
    if (bytes.byteLength < 16) return NOTHING;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const head = view.getUint32(0);
    const tiff = head >>> 16 === 0xffd8 ? jpegTiff(view) : head === 0x89504e47 ? pngTiff(view) : scanTiff(view, bytes);
    return tiff ? readTiff(tiff) : NOTHING;
  } catch {
    return NOTHING;
  }
}

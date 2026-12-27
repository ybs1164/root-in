import { describe, expect, it } from 'vitest';
import { readPhotoInfo } from './photoExif';

type Rational = [number, number][];

/** A TIFF block with the tags a phone writes: IFD0 → Exif and GPS. */
function tiff({ little = true, taken = '2026:12:27 11:42:30', lat = [[37, 1], [34, 1], [4788, 100]] as Rational, lon = [[126, 1], [58, 1], [3720, 100]] as Rational, refs = ['N', 'E'] } = {}): Uint8Array {
  const view = new DataView(new ArrayBuffer(400));
  const u16 = (at: number, v: number) => view.setUint16(at, v, little);
  const u32 = (at: number, v: number) => view.setUint32(at, v, little);
  const entry = (at: number, tag: number, type: number, count: number, value: number) => (u16(at, tag), u16(at + 2, type), u32(at + 4, count), u32(at + 8, value));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  const degrees = (at: number, v: Rational) => v.forEach(([a, b], i) => (u32(at + i * 8, a), u32(at + i * 8 + 4, b)));
  text(0, little ? 'II' : 'MM');
  u16(2, 42);
  u32(4, 8);
  u16(8, 2);
  entry(10, 0x8769, 4, 1, 60);
  entry(22, 0x8825, 4, 1, 100);
  u16(60, 1);
  entry(62, 0x9003, 2, 20, 200);
  text(200, taken);
  u16(100, 4);
  entry(102, 1, 2, 2, 0);
  text(110, refs[0]);
  entry(114, 2, 5, 3, 230);
  entry(126, 3, 2, 2, 0);
  text(134, refs[1]);
  entry(138, 4, 5, 3, 260);
  degrees(230, lat);
  degrees(260, lon);
  return new Uint8Array(view.buffer);
}

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const jpeg = (block: Uint8Array) => {
  const size = block.length + 8;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xe1, size >> 8, size & 255, ...ascii('Exif'), 0, 0, ...block, 0xff, 0xda, 0, 2]);
};
const seoul = { taken: { day: '2026-12-27', minutes: 11 * 60 + 42.5 }, center: [126.977, 37.57996666666667] };

describe('readPhotoInfo', () => {
  it('reads a JPEG, in either byte order', () => {
    for (const little of [true, false]) {
      const info = readPhotoInfo(jpeg(tiff({ little })));
      expect(info.taken).toEqual(seoul.taken);
      expect(info.center?.[0]).toBeCloseTo(seoul.center[0], 5);
      expect(info.center?.[1]).toBeCloseTo(seoul.center[1], 5);
    }
  });

  it('reads HEIC, WebP and PNG, whose block sits elsewhere in the file', () => {
    const block = tiff();
    const heic = new Uint8Array([0, 0, 0, 24, ...ascii('ftypheic'), ...ascii('Exif'), 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 0, 0, 6, ...ascii('Exif'), 0, 0, ...block]);
    const webp = new Uint8Array([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBPEXIF'), 144, 1, 0, 0, ...block]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 1, ...ascii('tEXt'), 0, 0, 0, 0, 0, 0, 0, 1, 144, ...ascii('eXIf'), ...block, 0, 0, 0, 0]);
    for (const file of [heic, webp, png]) {
      expect(readPhotoInfo(file).taken).toEqual(seoul.taken);
      expect(readPhotoInfo(file).center).not.toBeNull();
    }
  });

  it('puts south and west below zero', () => {
    const info = readPhotoInfo(jpeg(tiff({ refs: ['S', 'W'] })));
    expect(info.center?.map(Math.sign)).toEqual([-1, -1]);
  });

  it('gives what there is: no fix, a blanked location, an unset clock', () => {
    const zero: Rational = [[0, 1], [0, 1], [0, 1]];
    expect(readPhotoInfo(jpeg(tiff({ lat: zero, lon: zero }))).center).toBeNull();
    const none: Rational = [[0, 0], [0, 0], [0, 0]];
    expect(readPhotoInfo(jpeg(tiff({ lat: none, lon: none }))).center).toBeNull();
    const unset = readPhotoInfo(jpeg(tiff({ taken: '0000:00:00 00:00:00' })));
    expect(unset.taken).toBeNull();
    expect(unset.center).not.toBeNull();
    expect(readPhotoInfo(jpeg(tiff({ taken: '2026:02:31 10:00:00' }))).taken).toBeNull();
  });

  it('never throws on a file cut short or full of nonsense', () => {
    const whole = jpeg(tiff());
    for (let n = 0; n <= whole.length; n += 7) expect(() => readPhotoInfo(whole.slice(0, n))).not.toThrow();
    expect(readPhotoInfo(new Uint8Array(5000).fill(0x45))).toEqual({ taken: null, center: null });
    expect(readPhotoInfo(new Uint8Array())).toEqual({ taken: null, center: null });
  });
});

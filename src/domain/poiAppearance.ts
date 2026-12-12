import type { PlaceRef } from '../types/course';
import { APPROVED_POI_STICKERS } from './poiStickerKinds';
import { POI_STICKER_SCALE } from './poiStickerScale';
import { POI_STICKER_BOUNDS } from './poiStickerBounds';
import { pickedSticker, pickedStickerUrl } from './pickedPlaceStickers';

export interface PlaceArea {
  /** Place/building footprint in square metres. */
  areaM2?: number;
  /** Known site/parcel area, never the surrounding administrative district. */
  landAreaM2?: number;
}

export function parsePlaceArea(value: unknown): PlaceArea {
  if (!value || typeof value !== 'object') return {};
  const data = value as Record<string, unknown>;
  const result: PlaceArea = {};
  for (const key of ['areaM2', 'landAreaM2'] as const) {
    const n = data[key];
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) result[key] = n;
  }
  return result;
}

const approved = new Set<string>(APPROVED_POI_STICKERS);
export function poiStickerUrl(kind: PlaceRef['kind']): string | null {
  if (kind && pickedSticker(kind)) return pickedStickerUrl(kind);
  return kind && approved.has(kind) ? `${import.meta.env.BASE_URL}poi-stickers/${kind}.png` : null;
}

const SQUARE: readonly [number, number, number, number] = [-24, -24, 24, 24];
/** Where a kind's sticker is visible, in px from the 48px square's centre: [left, top, right, bottom]. */
export const stickerBounds = (kind: PlaceRef['kind']) => (kind && (POI_STICKER_BOUNDS[kind] ?? pickedSticker(kind)?.bounds)) || SQUARE;
/** How much a kind's sticker is scaled so every sticker shows about the same area. */
export const stickerScale = (kind: PlaceRef['kind']) => (kind && (POI_STICKER_SCALE[kind] ?? pickedSticker(kind)?.scale)) || 1;
/** How far a scaled sticker reaches below its 48px square: the name moves down that much. */
export const stickerBelow = (kind: PlaceRef['kind']) => Math.max(0, Math.ceil(stickerBounds(kind)[3] - 24));

/** A pin whose kind is unknown (yet) still shows a sticker; POIs always know theirs. */
const PIN_FALLBACK_KIND = 'building';

/** The place as a pin draws it: only on the map, so a kind found later still replaces the fallback. */
export function pinPlaceLook(place: PlaceRef): PlaceRef {
  return poiStickerUrl(place.kind) ? place : { ...place, kind: PIN_FALLBACK_KIND };
}

/** Shared visual area, compensating for each image's transparent padding and shape. */
export function poiAppearance(place: Pick<PlaceRef, 'kind'>) {
  return {
    sticker: poiStickerUrl(place.kind),
    size: 48,
    artScale: stickerScale(place.kind),
    below: stickerBelow(place.kind),
    rotation: 0,
    source: 'uniform',
  };
}

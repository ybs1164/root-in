import { APPROVED_POI_STICKERS } from './poiStickerKinds';
import { KIND_GROUPS, KIND_ICON, isPlaceKind, type PlaceKind } from './placeKinds';
import type { PlaceRef } from '../types/course';
import { stickerBounds } from './poiAppearance';
import { POI_STICKER_SCALE } from './poiStickerScale';

export interface StickerSection {
  label: string;
  kinds: PlaceKind[];
}

/**
 * Every place sticker there is artwork for, in the kind groups' order (식당,
 * 카페·디저트 …): what 스티커 선택 offers. A kind with no approved artwork can't
 * be picked (it would draw as a glyph), and an empty group is left out.
 */
export function stickerSections(): StickerSection[] {
  const kinds = APPROVED_POI_STICKERS.filter(isPlaceKind);
  return KIND_GROUPS.map((group) => ({ label: group.label, kinds: kinds.filter((kind) => KIND_ICON[kind] === group.icon) })).filter((s) => s.kinds.length > 0);
}

/** The sticker a place starts with in 스티커 선택: its own kind (or its pin's), else the building every unknown pin draws as. */
export function startSticker(place: PlaceRef, pinPlace?: PlaceRef): PlaceKind {
  const known = new Set<string>(APPROVED_POI_STICKERS);
  for (const kind of [place.kind, pinPlace?.kind]) if (kind && known.has(kind)) return kind;
  return 'building';
}

/** How much of a cell a picked-from sticker may cover, as a share of the cell's side. */
const STICKER_FILL = 0.86;

/**
 * A sticker drawn whole inside a square cell: its visible outline (the map's
 * per-image scale, so stickers keep the same weight as on the map) only shrunk
 * when it would spill out of the cell, and moved so that outline sits in the
 * middle. `scale` multiplies the image as fitted (object-fit: contain) in the
 * cell; `x`·`y` are shares of the cell's side.
 */
export function fitSticker(kind: PlaceKind): { scale: number; x: number; y: number } {
  const [left, top, right, bottom] = stickerBounds(kind);
  const artScale = POI_STICKER_SCALE[kind] || 1;
  const side = Math.max(right - left, bottom - top);
  const shrink = Math.min(1, (48 * STICKER_FILL) / side);
  return { scale: artScale * shrink, x: (-(left + right) / 2 / 48) * shrink, y: (-(top + bottom) / 2 / 48) * shrink };
}

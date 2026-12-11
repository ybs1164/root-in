import { APPROVED_POI_STICKERS } from './poiStickerKinds';
import { KIND_GROUPS, KIND_ICON, isPlaceKind, type PlaceKind } from './placeKinds';
import type { PlaceRef } from '../types/course';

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

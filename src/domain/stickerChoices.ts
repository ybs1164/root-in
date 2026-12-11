import { APPROVED_POI_STICKERS } from './poiStickerKinds';
import { isPlaceKind, type PlaceKind } from './placeKinds';
import stickerGroupFile from './stickerGroups.json';
import type { PlaceRef } from '../types/course';
import { stickerBounds } from './poiAppearance';
import { POI_STICKER_SCALE } from './poiStickerScale';

export interface StickerSection {
  label: string;
  /** The sticker that stands for the group on its chip. */
  cover: PlaceKind;
  kinds: PlaceKind[];
}

/** A group as the file keeps it: hand-made in the sticker group editor (tools/sticker-groups/). */
export interface StickerGroupFile {
  groups: { label: string; cover: string; kinds: string[] }[];
}

export const STICKER_GROUP_LABEL_MAX = 20;
/** Where a sticker no group took goes, so every sticker can still be picked. */
export const LEFTOVER_LABEL = '기타';

/**
 * 스티커 선택's groups, read from the hand-made file (stickerGroups.json, put
 * in with scripts/apply-sticker-groups.ts): only stickers there's artwork
 * for, each in the first group that names it; a group's cover must be one of
 * its own (else its first sticker); empty groups are dropped. Stickers no
 * group took end up in 기타, last.
 */
export function readStickerGroups(raw: unknown): StickerSection[] {
  const approved = new Set<string>(APPROVED_POI_STICKERS.filter(isPlaceKind));
  const taken = new Set<string>();
  const given = raw && typeof raw === 'object' && Array.isArray((raw as StickerGroupFile).groups) ? (raw as StickerGroupFile).groups : [];
  const sections: StickerSection[] = [];
  for (const group of given) {
    if (!group || typeof group !== 'object') continue;
    const label = typeof group.label === 'string' ? group.label.trim().slice(0, STICKER_GROUP_LABEL_MAX) : '';
    if (!label) continue;
    const kinds: PlaceKind[] = [];
    for (const k of Array.isArray(group.kinds) ? group.kinds : []) {
      if (typeof k !== 'string' || !approved.has(k) || taken.has(k)) continue;
      taken.add(k);
      kinds.push(k as PlaceKind);
    }
    if (!kinds.length) continue;
    const cover = kinds.find((k) => k === group.cover) ?? kinds[0];
    sections.push({ label, cover, kinds });
  }
  const left = APPROVED_POI_STICKERS.filter((k): k is PlaceKind => isPlaceKind(k) && !taken.has(k));
  if (left.length) {
    const leftover = sections.find((s) => s.label === LEFTOVER_LABEL);
    if (leftover) leftover.kinds.push(...left);
    else sections.push({ label: LEFTOVER_LABEL, cover: left[0], kinds: left });
  }
  return sections;
}

/** The file's text: a group a line, so a change reads as a small diff. */
export function formatStickerGroups(sections: readonly StickerSection[]): string {
  const lines = sections.map((g) => `    { "label": ${JSON.stringify(g.label)}, "cover": ${JSON.stringify(g.cover)}, "kinds": ${JSON.stringify(g.kinds).replace(/,/g, ', ')} }`);
  return `{\n  "groups": [\n${lines.join(',\n')}\n  ]\n}\n`;
}

const SECTIONS = readStickerGroups(stickerGroupFile);

/** Every place sticker there is artwork for, in its group: what 스티커 선택 offers. */
export function stickerSections(): StickerSection[] {
  return SECTIONS;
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

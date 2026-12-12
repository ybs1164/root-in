import { APPROVED_POI_STICKERS } from './poiStickerKinds';
import { isPickedKind, isPlaceKind, type PlaceKind } from './placeKinds';
import stickerGroupFile from './stickerGroups.json';
import type { PlaceRef } from '../types/course';
import { stickerBounds, stickerScale } from './poiAppearance';
import { PICKED_GROUPS } from './pickedPlaceStickers';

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
  const left = (APPROVED_POI_STICKERS as readonly string[]).filter((k): k is PlaceKind => isPlaceKind(k) && !taken.has(k));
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

/**
 * What 스티커 선택 offers: every place sticker that comes with the app, in its
 * group, then the hand-drawn groups got from the shop (`owned`, by label).
 */
export function stickerSections(owned: readonly string[] = []): StickerSection[] {
  return [...SECTIONS, ...PICKED_GROUPS.filter((g) => owned.includes(g.label))];
}

/** The place sticker groups on sale in the shop: the hand-drawn ones. */
export function saleGroups(): readonly StickerSection[] {
  return PICKED_GROUPS;
}

/** The sticker a place starts with in 스티커 선택: its own kind (or its pin's), else the building every unknown pin draws as. */
export function startSticker(place: PlaceRef, pinPlace?: PlaceRef): PlaceKind {
  const known = new Set<string>(APPROVED_POI_STICKERS);
  for (const kind of [place.kind, pinPlace?.kind]) if (kind && (known.has(kind) || isPickedKind(kind))) return kind;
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
  const artScale = stickerScale(kind);
  const side = Math.max(right - left, bottom - top);
  const shrink = Math.min(1, (48 * STICKER_FILL) / side);
  return { scale: artScale * shrink, x: (-(left + right) / 2 / 48) * shrink, y: (-(top + bottom) / 2 / 48) * shrink };
}

/**
 * The groups in the order I put them in 내 스티커함 (groups I never moved keep
 * their place after the ones I did, in the file's order). The stickers inside
 * a group keep the file's order.
 */
export function arrangeSections(sections: readonly StickerSection[], order: readonly string[]): StickerSection[] {
  const at = (s: StickerSection) => {
    const i = order.indexOf(s.label);
    return i < 0 ? order.length : i;
  };
  return sections
    .map((s, i) => ({ s, i }))
    .sort((a, b) => at(a.s) - at(b.s) || a.i - b.i)
    .map(({ s }) => s);
}

/** The groups 스티커 선택 shows: arranged, without the hidden ones — never none. */
export function shownSections(sections: readonly StickerSection[], prefs: { order: readonly string[]; hidden: readonly string[] }): StickerSection[] {
  const arranged = arrangeSections(sections, prefs.order);
  const shown = arranged.filter((s) => !prefs.hidden.includes(s.label));
  return shown.length ? shown : arranged.slice(0, 1);
}

/** The group a sticker sits in (each sticker is in exactly one). */
export function groupOf(kind: PlaceKind, sections: readonly StickerSection[] = [...SECTIONS, ...PICKED_GROUPS]): StickerSection | undefined {
  return sections.find((s) => s.kinds.includes(kind));
}

/**
 * The sticker 스티커 선택 starts on: the place's own (`startSticker`) — none
 * when its group is hidden in 내 스티커함, so it starts unpicked.
 */
export function firstSticker(place: PlaceRef, pinPlace: PlaceRef | undefined, hidden: readonly string[]): PlaceKind | null {
  const kind = startSticker(place, pinPlace);
  const group = groupOf(kind);
  return group && hidden.includes(group.label) ? null : kind;
}

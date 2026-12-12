import pickedFile from './pickedPlaceStickers.json';
import { isPickedKind, type PickedKind, type PlaceKind } from './placeKinds';

/**
 * The hand-drawn place sticker sets (picked in output/sticker-picker-2026-12-12,
 * put in by scripts/apply-sticker-picks.ts): sold in the sticker shop's
 * 색다른 장소 스티커 one group at a time, then offered in 스티커 선택 like
 * the place stickers that come with the app. Each sticker is a kind of its own
 * (`pick-<set>-<name>`) that only says how a place looks.
 */
export interface PickedGroup {
  label: string;
  cover: PlaceKind;
  kinds: PlaceKind[];
}

/** A group's banner in the shop, like a pack theme's: its title (Latin), its colour and the title's. */
export interface PickedBanner {
  name: string;
  color: string;
  ink: string;
}

const HEX = /^#[0-9a-f]{6}$/;

interface PickedSticker {
  label: string;
  scale: number;
  bounds: readonly [number, number, number, number];
}

const STICKERS = pickedFile.stickers as unknown as Record<string, PickedSticker>;

/** The groups on sale, in the file's order; stickers with no artwork are left out. */
export const PICKED_GROUPS: readonly PickedGroup[] = pickedFile.groups
  .map((g) => ({ label: g.label, kinds: g.kinds.filter(isPickedKind) as PlaceKind[], cover: g.cover }))
  .filter((g) => g.kinds.length)
  .map((g) => ({ ...g, cover: (g.kinds as string[]).includes(g.cover) ? (g.cover as PickedKind) : g.kinds[0] }));

const BANNERS = new Map<string, PickedBanner>(
  pickedFile.groups
    .filter((g) => typeof g.name === 'string' && HEX.test(g.color) && HEX.test(g.ink))
    .map((g) => [g.label, { name: g.name, color: g.color, ink: g.ink }]),
);

/** The banner of a group on sale (by label); none for the groups that come with the app. */
export const pickedBanner = (label: string): PickedBanner | undefined => BANNERS.get(label);

/** A picked sticker's map scale and visible outline, measured when it was put in. */
export const pickedSticker = (kind: string | undefined): PickedSticker | undefined =>
  kind && isPickedKind(kind) ? STICKERS[kind] : undefined;

export const pickedStickerUrl = (kind: string): string => `${import.meta.env.BASE_URL}poi-stickers/picks/${kind}.png`;

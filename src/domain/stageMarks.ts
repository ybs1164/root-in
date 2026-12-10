import { areaContains, type AdminArea } from './adminAreas';
import type { StoredPing } from './dayPings';
import type { LonLat, MapViewport } from './districtMap';
import { heatLevels } from './mapStage';
import { poiStickerUrl } from './poiAppearance';
import type { PlaceKind } from './placeKinds';

/**
 * Laid on the main map's steps: an area's name; one of my pings (`ping`, A:
 * a pin and its place's name); a kind of place I pinged there (`sort`, B: its
 * sticker alone, one per kind); or (`spot`, C and D) a ping's pin right where
 * it was taken, its place's name under it. Only spots take taps (the ping's
 * place opens); elsewhere a tap picks the area under the mark.
 */
export interface StageMark {
  key: string;
  kind: 'name' | 'ping' | 'sort' | 'spot';
  center: LonLat;
  label: string;
  /** `sort`: the kind whose sticker it shows. */
  placeKind?: PlaceKind;
  /** `spot`: the ping it stands for. */
  ping?: StoredPing;
}

/** A ping whose place's kind is unknown (or has no sticker) shows as a building, as a pin does. */
export const UNKNOWN_KIND: PlaceKind = 'building';
/** The kind whose sticker stands for a ping on B. */
export const pingKind = (ping: StoredPing): PlaceKind => (ping.kind && poiStickerUrl(ping.kind) ? ping.kind : UNKNOWN_KIND);

/** How many of my latest pings each piece shows. */
export const PINGS_PER_AREA = 3;
/** A ping's place name is cut to this many characters (…). */
export const PING_NAME_MAX = 8;

/** My pings in each area (newest first), by area code. Each ping counts for the first area it's in. */
export function pingsByArea(areas: AdminArea[], pings: StoredPing[]): Map<string, StoredPing[]> {
  const by = new Map<string, StoredPing[]>(areas.map((a) => [a.code, []]));
  for (const ping of pings) {
    const [lon, lat] = ping.center;
    const area = areas.find((a) => lon >= a.bbox.west && lon <= a.bbox.east && lat >= a.bbox.south && lat <= a.bbox.north &&
      areaContains(a, ping.center));
    if (area) by.get(area.code)!.push(ping);
  }
  for (const list of by.values()) list.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return by;
}

/** Each area's shade (`heatLevels`) by how many of my pings are in it. */
export function heatByArea(by: Map<string, StoredPing[]>): Record<string, number> {
  return heatLevels(new Map([...by].map(([code, list]) => [code, list.length])));
}

/**
 * C and D (2026-12-10): a pin for each place I pinged in these areas, where it
 * is, its tip on the spot (no name: the pins already say where). Pings at the
 * same place (~10 m) draw one pin.
 */
export function pingSpots(by: Map<string, StoredPing[]>): StageMark[] {
  const seen = new Set<string>();
  const marks: StageMark[] = [];
  for (const list of by.values()) {
    for (const ping of list) {
      const at = `${ping.center[0].toFixed(4)},${ping.center[1].toFixed(4)}`;
      if (seen.has(at)) continue;
      seen.add(at);
      marks.push({ key: `spot:${ping.id}`, kind: 'spot', center: ping.center, label: cut(ping.name, SPOT_NAME_MAX), ping });
    }
  }
  return marks;
}

interface Box { x0: number; y0: number; x1: number; y1: number }
const overlaps = (a: Box, b: Box, gap: number) => a.x0 - gap < b.x1 && b.x0 - gap < a.x1 && a.y0 - gap < b.y1 && b.y0 - gap < a.y1;

/** Screen pixels for this zoom (Web Mercator, so it matches the map); the pan doesn't matter, only distances. */
function projector(viewport: MapViewport) {
  const { bounds, widthPx } = viewport;
  const pxPerDeg = widthPx / (bounds.east - bounds.west);
  const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * (180 / Math.PI);
  const project = ([lon, lat]: LonLat) => ({ x: (lon - bounds.west) * pxPerDeg, y: -mercY(lat) * pxPerDeg });
  const unproject = (x: number, y: number): LonLat => [
    x / pxPerDeg + bounds.west,
    (Math.atan(Math.exp((-y / pxPerDeg) * (Math.PI / 180))) * 360) / Math.PI - 90,
  ];
  return { project, unproject };
}

/** A small seeded random (mulberry32): the same pings land in the same spots every time. */
function random(seedText: string): () => number {
  let seed = 2166136261;
  for (let i = 0; i < seedText.length; i++) seed = Math.imul(seed ^ seedText.charCodeAt(i), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAME_H = 17;
const NAME_CHAR_W = 12;
/** The name sits this far below the middle of its land (.map-stage-name's offset). */
export const NAME_DROP_PX = 10;
const PING_H = 26;
/** B's kind stickers: this square, laid side by side. */
export const SORT_PX = 22;
/** B's stickers grow with the map only a little (2026-12-11): this power of the zoom, within these bounds. */
const GROW_POWER = 0.3;
const GROW_MIN = 0.7;
const GROW_MAX = 1.8;

/** How much bigger B's stickers draw: the map zoomed from `laidMpp` (their layout) to `mpp`, softened. */
export function stageGrow(laidMpp: number, mpp: number): number {
  if (!(laidMpp > 0 && mpp > 0)) return 1;
  return Math.min(GROW_MAX, Math.max(GROW_MIN, (laidMpp / mpp) ** GROW_POWER));
}
/** A spot's place name is cut to this many characters (…). */
const SPOT_NAME_MAX = 10;
const PING_ICON_W = 22;
const PING_CHAR_W = 12;
const GAP_PX = 4;
const TRIES = 80;
/** Grid steps across a piece when looking for the middle of its land. */
const MIDDLE_GRID = 14;

const cut = (name: string, max: number) => (name.length > max ? `${name.slice(0, max - 1)}…` : name);

/**
 * Names and pings for A or B (2026-12-08): each area's name a little below
 * the middle of its land (the point of its biggest piece furthest inside it,
 * from a grid), and its newest `PINGS_PER_AREA` pings (a pin and the place's
 * name) at random spots on that land, none over another mark. A ping that
 * finds no free spot (a small area at this zoom) is left out.
 */
export function placeStageMarks(
  areas: AdminArea[],
  by: Map<string, StoredPing[]>,
  viewport: MapViewport,
  shortName: (name: string) => string,
  sorts = false,
): StageMark[] {
  if (!(viewport.widthPx > 0 && viewport.bounds.east > viewport.bounds.west)) return [];
  const { project, unproject } = projector(viewport);
  const placed: Box[] = [];
  const marks: StageMark[] = [];
  const shapes = areas.map((area) => {
    // The biggest piece, in pixels.
    const pieces = area.polygons.map((rings) => rings.map((ring) => ring.map(project)));
    const size = (ring: { x: number; y: number }[]) => Math.abs(ring.reduce((sum, p, i) => {
      const q = ring[(i + 1) % ring.length];
      return sum + p.x * q.y - q.x * p.y;
    }, 0)) / 2;
    const main = pieces.reduce((best, piece) => (size(piece[0]) > size(best[0]) ? piece : best), pieces[0]);
    return { area, main };
  }).filter((s) => s.main?.[0]?.length);

  const inside = (piece: { x: number; y: number }[][], x: number, y: number) => {
    let hit = false;
    for (const ring of piece) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i];
        const b = ring[j];
        if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
      }
    }
    return hit;
  };
  const edgeDistance = (piece: { x: number; y: number }[][], x: number, y: number) => {
    let best = Infinity;
    for (const ring of piece) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[j];
        const b = ring[i];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy)));
      }
    }
    return best;
  };
  const boxOf = (piece: { x: number; y: number }[][]) => {
    const xs = piece[0].map((p) => p.x);
    const ys = piece[0].map((p) => p.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };

  // Names first: each area always gets its name, on its land where it fits
  // (the spot deepest inside whose whole label stays on it), else at the
  // middle of the land anyway.
  const middles = shapes.map(({ area, main }) => {
    const box = boxOf(main);
    const label = shortName(area.name);
    const w = label.length * NAME_CHAR_W + 4;
    const labelAt = (x: number, y: number): Box => {
      const ly = y + NAME_DROP_PX;
      return { x0: x - w / 2, x1: x + w / 2, y0: ly - NAME_H / 2, y1: ly + NAME_H / 2 };
    };
    const fits = (b: Box) => [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1], [(b.x0 + b.x1) / 2, b.y0], [(b.x0 + b.x1) / 2, b.y1]]
      .every(([px, py]) => inside(main, px, py));
    const spots: { x: number; y: number; d: number }[] = [];
    for (let i = 0; i <= MIDDLE_GRID; i++) {
      for (let j = 0; j <= MIDDLE_GRID; j++) {
        const x = box.x0 + ((box.x1 - box.x0) * i) / MIDDLE_GRID;
        const y = box.y0 + ((box.y1 - box.y0) * j) / MIDDLE_GRID;
        if (inside(main, x, y)) spots.push({ x, y, d: edgeDistance(main, x, y) });
      }
    }
    spots.sort((a, b) => b.d - a.d);
    const best = spots.find((p) => fits(labelAt(p.x, p.y))) ?? spots[0] ?? { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2, d: 0 };
    placed.push(labelAt(best.x, best.y));
    marks.push({ key: `name:${area.code}`, kind: 'name', center: unproject(best.x, best.y), label });
    return { area, main, box };
  });

  // B (2026-12-11): every ping I took in the area as its place kind's
  // sticker, right where it was taken (one per spot) — no names, no pins.
  if (sorts) {
    const seen = new Set<string>();
    for (const { area } of middles) {
      for (const ping of by.get(area.code) ?? []) {
        const at = `${ping.center[0].toFixed(4)},${ping.center[1].toFixed(4)}`;
        if (seen.has(at)) continue;
        seen.add(at);
        const kind = pingKind(ping);
        marks.push({ key: `sort:${ping.id}`, kind: 'sort', center: ping.center, label: kind, placeKind: kind, ping });
      }
    }
    return marks;
  }

  for (const { area, main, box } of middles) {
    const pings = (by.get(area.code) ?? []).slice(0, PINGS_PER_AREA);
    for (const ping of pings) {
      const label = cut(ping.name, PING_NAME_MAX);
      const w = PING_ICON_W + label.length * PING_CHAR_W + 6;
      const next = random(`${area.code}:${ping.id}`);
      for (let t = 0; t < TRIES; t++) {
        const x = box.x0 + (box.x1 - box.x0) * next();
        const y = box.y0 + (box.y1 - box.y0) * next();
        const mine = { x0: x - w / 2, x1: x + w / 2, y0: y - PING_H / 2, y1: y + PING_H / 2 };
        // On the land, end to end, and clear of every other mark.
        if (![[x, y], [mine.x0, y], [mine.x1, y]].every(([px, py]) => inside(main, px, py))) continue;
        if (placed.some((other) => overlaps(mine, other, GAP_PX))) continue;
        placed.push(mine);
        marks.push({ key: `ping:${ping.id}`, kind: 'ping', center: unproject(x, y), label });
        break;
      }
    }
  }
  return marks;
}

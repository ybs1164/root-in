import { areaContains, type AdminArea } from './adminAreas';
import type { StoredPing } from './dayPings';
import type { LonLat, MapViewport } from './districtMap';
import { heatLevels } from './mapStage';
import { poiStickerUrl } from './poiAppearance';
import type { PlaceKind } from './placeKinds';

/**
 * Laid on the main map's steps: an area's name; a place I pinged (`sort`, A
 * and B: its kind's sticker alone, where it was taken); or (`spot`, C and D) a ping's pin right where
 * it was taken, its place's name under it. Only spots take taps (the ping's
 * place opens, as do stickers); elsewhere a tap picks the area under the mark.
 */
export interface StageMark {
  key: string;
  kind: 'name' | 'sort' | 'spot';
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

const NAME_H = 17;
const NAME_CHAR_W = 12;
/** The name sits this far below the middle of its land (.map-stage-name's offset). */
export const NAME_DROP_PX = 10;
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
/** Grid steps across a piece when looking for the middle of its land. */
const MIDDLE_GRID = 14;

/** A ring's size in square pixels. */
const ringSize = (ring: { x: number; y: number }[]) => Math.abs(ring.reduce((sum, p, i) => {
  const q = ring[(i + 1) % ring.length];
  return sum + p.x * q.y - q.x * p.y;
}, 0)) / 2;

/** A's stickers: one for about this much land (square pixels, ~3 stickers' worth), within these bounds. */
const LAND_PER_STICKER = SORT_PX * SORT_PX * 3;
export const AREA_STICKERS_MAX = 8;
/** How many stickers a 시도 with this much land (square pixels) shows: at least one. */
export const stickerBudget = (landPx: number) =>
  Math.max(1, Math.min(AREA_STICKERS_MAX, Math.floor(landPx / LAND_PER_STICKER)));

/**
 * Which of an area's pings show as stickers, at most `budget`: one of each
 * kind first (the most pinged kinds first, so the rarest drop when the land
 * is small), then the rest shared by how often each kind was pinged (the
 * most pinged gets the most). Pings at one spot count once; a kind's second
 * sticker is the spot furthest from those it already has.
 */
export function pickAreaStickers(pings: StoredPing[], budget: number): StoredPing[] {
  const seen = new Set<string>();
  const kinds = new Map<PlaceKind, StoredPing[]>();
  for (const ping of pings) {
    const at = `${ping.center[0].toFixed(4)},${ping.center[1].toFixed(4)}`;
    if (seen.has(at)) continue;
    seen.add(at);
    const kind = pingKind(ping);
    kinds.set(kind, [...(kinds.get(kind) ?? []), ping]);
  }
  const order = [...kinds].sort((a, b) => b[1].length - a[1].length);
  const take = new Map(order.slice(0, budget).map(([kind]) => [kind, 1]));
  let left = budget - take.size;
  // Extras by share of pings (largest remainder), never more than the kind has.
  while (left > 0) {
    let best: PlaceKind | null = null;
    let bestNeed = 0;
    for (const [kind, list] of order) {
      const has = take.get(kind) ?? 0;
      if (!has || has >= list.length) continue;
      const need = list.length / (has + 1);
      if (need > bestNeed) [best, bestNeed] = [kind, need];
    }
    if (!best) break;
    take.set(best, take.get(best)! + 1);
    left--;
  }
  const picked: StoredPing[] = [];
  for (const [kind, list] of order) {
    const chosen: StoredPing[] = [];
    for (let n = take.get(kind) ?? 0; n > 0; n--) {
      const far = (p: StoredPing) => Math.min(...chosen.map((c) => Math.hypot(c.center[0] - p.center[0], c.center[1] - p.center[1])));
      const rest = list.filter((p) => !chosen.includes(p));
      chosen.push(chosen.length ? rest.reduce((a, b) => (far(b) > far(a) ? b : a)) : rest[0]);
    }
    picked.push(...chosen);
  }
  return picked;
}

/** Where a sticker tries to go, in half-stickers from where it was taken: there first, then nearer to further. */
const NUDGES: [number, number][] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1],
  [2, 0], [-2, 0], [0, 2], [0, -2], [2, 1], [-2, 1], [2, -1], [-2, -1], [1, 2], [-1, 2], [1, -2], [-1, -2]];

const cut = (name: string, max: number) => (name.length > max ? `${name.slice(0, max - 1)}…` : name);

/**
 * Names and stickers for A or B (2026-12-08): each area's name a little below
 * the middle of its land (the point of its biggest piece furthest inside it,
 * from a grid), and my pings as their kinds' stickers where they were taken —
 * on B all of them, on A as many as each 시도's land holds.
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
    const main = pieces.reduce((best, piece) => (ringSize(piece[0]) > ringSize(best[0]) ? piece : best), pieces[0]);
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

  // A (2026-12-11): stickers of the kinds I pinged in each 시도, as many as
  // its land holds (`stickerBudget`), every kind before a second of any
  // (`pickAreaStickers`), each where it was taken — nudged a little only
  // when it would hide another sticker or a name (half over is fine).
  const half = SORT_PX / 2;
  const stickers: { x: number; y: number }[] = [];
  const hides = (x: number, y: number) =>
    stickers.some((o) => Math.abs(o.x - x) < half && Math.abs(o.y - y) < half) ||
    placed.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1);
  for (const { area } of middles) {
    const list = by.get(area.code) ?? [];
    if (!list.length) continue;
    const land = area.polygons.reduce((sum, rings) => sum + ringSize(rings[0].map(project)), 0);
    for (const ping of pickAreaStickers(list, stickerBudget(land))) {
      const at = project(ping.center);
      const spot = NUDGES.map(([dx, dy]) => ({ x: at.x + dx * half, y: at.y + dy * half })).find((p) => !hides(p.x, p.y));
      if (!spot) continue;
      stickers.push(spot);
      const kind = pingKind(ping);
      marks.push({ key: `sort:${ping.id}`, kind: 'sort', center: unproject(spot.x, spot.y), label: kind, placeKind: kind, ping });
    }
  }
  return marks;
}

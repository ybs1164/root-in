import { areaContains, type AdminArea } from './adminAreas';
import type { StoredPing } from './dayPings';
import type { LonLat, MapViewport } from './districtMap';
import { heatLevels } from './mapStage';
import { pingKinds, UNKNOWN_KIND, type MapSpot } from './mapSpots';
import { poiStickerUrl } from './poiAppearance';
import type { PlaceKind } from './placeKinds';

/**
 * Laid on the main map's steps: an area's name, or a place I pinged (`sort`,
 * every step: its kind's sticker alone, where it was taken). Only stickers
 * take taps (A: into their 시도; B: into their 시군구; C: into D and the place's
 * card; D: the card); elsewhere a tap picks the area under the mark.
 */
export interface StageMark {
  key: string;
  kind: 'name' | 'sort';
  center: LonLat;
  label: string;
  /** `sort`: the kinds whose stickers it shows, side by side (one place, one name). */
  kinds?: PlaceKind[];
  /** `sort`: the ping it stands for. */
  ping?: StoredPing;
  /** `sort` on C and D: the place's name, under the sticker. */
  caption?: string;
}

/** The kind whose sticker stands for a ping. */
export const pingKind = (ping: StoredPing): PlaceKind => (ping.kind && poiStickerUrl(ping.kind) ? ping.kind : UNKNOWN_KIND);
/** Every sticker of a place (or of one ping). */
const stickersOf = (ping: StoredPing | MapSpot): PlaceKind[] => {
  const kinds = ('kinds' in ping ? ping.kinds : pingKinds(ping)).filter((k) => poiStickerUrl(k));
  return kinds.length ? kinds : [UNKNOWN_KIND];
};

/** My pings in each area (newest first), by area code. Each ping counts for the first area it's in. */
export function pingsByArea<P extends StoredPing>(areas: AdminArea[], pings: readonly P[]): Map<string, P[]> {
  const by = new Map<string, P[]>(areas.map((a) => [a.code, []]));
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
 * B, C and D: my places (`mapSpots`: one per place, however often pinged),
 * each with its stickers where it is — on C and D (`named`) with its name
 * under them. The map keeps them off one another (`layOutStageMarks`).
 */
export function pingSpots(spots: readonly MapSpot[], named = false): StageMark[] {
  return spots.map((spot) => ({
    key: `sort:${spot.id}`, kind: 'sort', center: spot.center, label: spot.kinds[0], kinds: spot.kinds, ping: spot,
    ...(named ? { caption: cut(spot.name, CAPTION_MAX) } : {}),
  }));
}

/** C and D's place names under the stickers are cut to this many characters (…). */
const CAPTION_MAX = 10;
const cut = (name: string, max: number) => (name.length > max ? `${name.slice(0, max - 1)}…` : name);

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
/** Room between one place's own stickers. */
const STICKER_GAP_PX = 2;
/** How many of a place's stickers stand in a row (four are two and two). */
export const stickerColumns = (n: number) => (n <= 3 ? n : Math.ceil(Math.sqrt(n)));
/** The box `n` stickers of `px` take, laid in rows. */
export function stickerGridSize(n: number, px: number): { w: number; h: number } {
  const cols = stickerColumns(n);
  const rows = Math.ceil(n / cols);
  return { w: cols * px + (cols - 1) * STICKER_GAP_PX, h: rows * px + (rows - 1) * STICKER_GAP_PX };
}
/** B's stickers grow with the map only a little (2026-12-11): this power of the zoom, within these bounds. */
const GROW_POWER = 0.3;
const GROW_MIN = 0.7;
const GROW_MAX = 1.8;

/** D's stickers may grow further (2026-12-11): zoomed right in on a place, they're its mark. */
export const DONG_GROW_MAX = 2.4;

/** How much bigger the stickers draw: the map zoomed from `laidMpp` (their layout) to `mpp`, softened, at most `max`. */
export function stageGrow(laidMpp: number, mpp: number, max = GROW_MAX): number {
  if (!(laidMpp > 0 && mpp > 0)) return 1;
  return Math.min(max, Math.max(GROW_MIN, (laidMpp / mpp) ** GROW_POWER));
}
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
    // A place with several stickers counts once for each.
    for (const kind of stickersOf(ping)) {
      const at = `${kind}@${ping.center[0].toFixed(4)},${ping.center[1].toFixed(4)}`;
      if (seen.has(at)) continue;
      seen.add(at);
      kinds.set(kind, [...(kinds.get(kind) ?? []), { ...ping, kind }]);
    }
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

/**
 * Names and stickers for A or B (2026-12-08): each area's name a little below
 * the middle of its land (the point of its biggest piece furthest inside it,
 * from a grid), and my pings as their kinds' stickers where they were taken —
 * on B all of them, on A as many as each 시도's land holds.
 */
export function placeStageMarks(
  areas: AdminArea[],
  by: Map<string, MapSpot[]>,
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
  if (sorts) return [...marks, ...pingSpots([...by.values()].flat())];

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
      marks.push({ key: `sort:${ping.id}:${kind}`, kind: 'sort', center: unproject(spot.x, spot.y), label: kind, kinds: [kind], ping });
    }
  }
  return marks;
}

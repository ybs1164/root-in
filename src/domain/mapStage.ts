import type { AdminArea } from './adminAreas';
import type { Bbox, LonLat, MapViewport } from './districtMap';
import { metersPerPixel } from './districtMap';

/**
 * The main map's steps (2026-12-08, experiment):
 * A `nation` — every 시도;
 * B `sido` — one 시도 fitted and split into its 시군구;
 * C `sgg` — one 시군구 fitted and split into its 읍면동;
 * D `dong` — one 읍면동 of C.
 * Taps step (on the land in, on the blank space around it back); a pinch or
 * wheel (2026-12-10) only zooms the step in for a closer look and back out to
 * where it was fitted, never past it, and never changes the step. Every step
 * shows only its own land: the rest is hidden (`AreaMap.alone`).
 */
export type MapStage =
  | { level: 'nation' }
  | { level: 'sido'; code: string; name: string; bbox: Bbox }
  | { level: 'sgg'; code: string | null; name: string; bbox: Bbox | null; floorMpp: number | null }
  | { level: 'dong'; code: string; name: string; bbox: Bbox; floorMpp: number | null; sgg: { code: string; name: string; bbox: Bbox } };

/**
 * What the area worker splits for a stage: everything into 시도, one 시도 into
 * 시군구, or 시군구 into 읍면동. A, B and C colour each piece by how many of
 * my pings are in it (`heat`: area code → `heatLevels`).
 */
export type AreaStage =
  | { level: 'nation'; heat?: Record<string, number> }
  | { level: 'sido'; code: string; heat?: Record<string, number> }
  | { level: 'sgg'; code?: string; heat?: Record<string, number> }
  | { level: 'dong'; sgg: string; code: string };

/** Among the pinged pieces: the top this share is the deepest shade… */
export const HEAT_TOP = 0.1;
/** …and the bottom this share the lightest. */
export const HEAT_BOTTOM = 0.5;

/**
 * Each piece's shade by my pings in it (2026-12-10), ranked among the pieces
 * shown with it: 0 none, then of the pinged ones the bottom half 1, the top
 * tenth 3 (the most pinged always), the rest 2. Pieces with the same count
 * share a shade: a piece's rank is how many pinged pieces have more.
 */
export function heatLevels(counts: Map<string, number>): Record<string, number> {
  const pinged = [...counts.values()].filter((n) => n > 0);
  const heat: Record<string, number> = {};
  for (const [code, count] of counts) {
    if (count <= 0) { heat[code] = 0; continue; }
    const above = pinged.filter((n) => n > count).length;
    heat[code] = above < pinged.length * HEAT_TOP ? 3 : above >= pinged.length * HEAT_BOTTOM ? 1 : 2;
  }
  return heat;
}

export function areaStageOf(stage: MapStage): AreaStage {
  if (stage.level === 'sido') return { level: 'sido', code: stage.code };
  if (stage.level === 'sgg' && stage.code) return { level: 'sgg', code: stage.code };
  if (stage.level === 'dong') return { level: 'dong', sgg: stage.sgg.code, code: stage.code };
  return { level: stage.level };
}

/**
 * The mainland, Jeju and the near islands: A fits this (Ulleung and Dokdo
 * would make the whole of it a third smaller on a phone).
 */
export const NATION_BBOX: Bbox = { west: 125.75, east: 129.65, south: 33.1, north: 38.62 };
export const NATION_NAME = '전국';

/**
 * The main map shows only places I pinged (2026-12-08): the nearby places'
 * stickers stay off at every step. They're still looked up (a pin with no
 * kind takes its POI's, the crosshair names the spot).
 */
export const NEARBY_PLACES_SHOWN = false;

/** Long 시도 names that don't shorten by just dropping the suffix. */
const SIDO_SHORT: Record<string, string> = {
  충청북도: '충북', 충청남도: '충남', 전라북도: '전북', 전라남도: '전남', 경상북도: '경북', 경상남도: '경남',
  전북특별자치도: '전북',
};

/** 서울특별시 → 서울, 경상북도 → 경북, 강원특별자치도 → 강원, 전남광주통합특별시 → 전남광주. */
export function shortSidoName(name: string): string {
  if (SIDO_SHORT[name]) return SIDO_SHORT[name];
  const short = name.replace(/(통합특별시|특별자치시|특별자치도|특별시|광역시|도)$/, '');
  return short || name;
}

/** 수원시영통구 → 수원시 영통구 (the data has no space); 강남구 stays. */
export function shortSggName(name: string): string {
  return name.replace(/^(.+?시)(.+[구])$/, '$1 $2');
}

export function stageTitle(stage: MapStage): string {
  if (stage.level === 'nation') return NATION_NAME;
  if (stage.level === 'sido') return shortSidoName(stage.name);
  if (stage.level === 'dong') return stage.name;
  return stage.name ? shortSggName(stage.name) : '';
}

/** Pieces at least this share of an area's largest piece set the box it's fitted to. */
const MAIN_PIECE = 0.25;
/** Smaller pieces (islands) count too when they lie within this share of that box's size from it. */
const NEAR_PIECE = 0.25;

/**
 * The box an area is fitted to: its main pieces and the islands near them,
 * not far ones — 경북's box would reach out to Ulleung and Dokdo and fit the
 * East Sea, Incheon's to Baengnyeong.
 */
export function fitBboxOf(area: AdminArea): Bbox {
  const pieces = area.polygons.map(([outer]) => {
    const box = { west: Infinity, east: -Infinity, south: Infinity, north: -Infinity };
    let twice = 0;
    outer.forEach(([x, y], i) => {
      box.west = Math.min(box.west, x); box.east = Math.max(box.east, x);
      box.south = Math.min(box.south, y); box.north = Math.max(box.north, y);
      const [nx, ny] = outer[(i + 1) % outer.length];
      twice += x * ny - nx * y;
    });
    return { box, size: Math.abs(twice) };
  }).filter((p) => Number.isFinite(p.box.west));
  if (!pieces.length) return area.bbox;
  const largest = Math.max(...pieces.map((p) => p.size));
  const union = (boxes: Bbox[]): Bbox => ({
    west: Math.min(...boxes.map((b) => b.west)), east: Math.max(...boxes.map((b) => b.east)),
    south: Math.min(...boxes.map((b) => b.south)), north: Math.max(...boxes.map((b) => b.north)),
  });
  const main = union(pieces.filter((p) => p.size >= largest * MAIN_PIECE).map((p) => p.box));
  const reachX = (main.east - main.west) * NEAR_PIECE;
  const reachY = (main.north - main.south) * NEAR_PIECE;
  const near = pieces.filter((p) => p.box.west >= main.west - reachX && p.box.east <= main.east + reachX &&
    p.box.south >= main.south - reachY && p.box.north <= main.north + reachY);
  return union([main, ...near.map((p) => p.box)]);
}

export interface FitBox {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

const M_PER_DEG_LAT = 110_540;
const M_PER_DEG_LON_EQ = 111_320;

/**
 * Meters per CSS pixel once `bbox` is fitted into the padded box — the scale
 * C stays at or closer than. Flat-earth, like `metersPerPixel`.
 */
export function fitMpp(bbox: Bbox, box: FitBox): number {
  const lat = ((bbox.south + bbox.north) / 2) * (Math.PI / 180);
  const wide = (bbox.east - bbox.west) * M_PER_DEG_LON_EQ * Math.cos(lat);
  const tall = (bbox.north - bbox.south) * M_PER_DEG_LAT;
  const w = Math.max(box.width - box.padding.left - box.padding.right, 40);
  const h = Math.max(box.height - box.padding.top - box.padding.bottom, 40);
  return Math.max(wide / w, tall / h);
}

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * (180 / Math.PI);
const latOf = (y: number) => (Math.atan(Math.exp(y * (Math.PI / 180))) * 360) / Math.PI - 90;

/**
 * Where fitting `bbox` into the padded box will leave the map (Web Mercator,
 * as MapLibre fits): a step draws its areas for this while the map glides
 * there, so they are ready when it lands.
 */
export function fitViewport(bbox: Bbox, box: FitBox): MapViewport {
  const { width, height, padding } = box;
  const w = Math.max(width - padding.left - padding.right, 40);
  const h = Math.max(height - padding.top - padding.bottom, 40);
  const pxPerDeg = Math.min(w / Math.max(bbox.east - bbox.west, 1e-9), h / Math.max(mercY(bbox.north) - mercY(bbox.south), 1e-9));
  // The box's middle sits at the padded area's middle, off the screen's by half the padding difference.
  const x = (bbox.west + bbox.east) / 2 - (padding.left - padding.right) / 2 / pxPerDeg;
  const y = (mercY(bbox.north) + mercY(bbox.south)) / 2 + (padding.top - padding.bottom) / 2 / pxPerDeg;
  return {
    bounds: {
      west: x - width / 2 / pxPerDeg, east: x + width / 2 / pxPerDeg,
      south: latOf(y - height / 2 / pxPerDeg), north: latOf(y + height / 2 / pxPerDeg),
    },
    widthPx: width,
  };
}

/** C is let out this far past its floor (a good half zoom step) before it counts as leaving for B. */
export const FLOOR_SLACK = 1.6;
/** In A or B the map zoomed in this far by itself (a search, a pin, a route): it's in C now. */
export const DIVE_RATIO = 0.6;
export type SettleAction =
  | { kind: 'none' }
  | { kind: 'toSido'; at: LonLat }
  | { kind: 'toSgg'; at: LonLat }
  | { kind: 'refocusSido'; at: LonLat }
  | { kind: 'refocusSgg'; at: LonLat }
  | { kind: 'outToSgg' }
  | { kind: 'refit' };

/** Zoomed back out this close to a step's fit, it counts as all the way out. */
export const FLOOR_REACHED = 0.97;
/** Dragged this far (px) off the fit while all the way out: the step glides back into place. */
export const REFIT_PX = 12;

export const viewportCenter = ({ bounds }: MapViewport): LonLat =>
  [(bounds.west + bounds.east) / 2, (bounds.south + bounds.north) / 2];

/**
 * What to do once the map comes to rest, outside a step the app made itself.
 * `fitted` is where the last step left the map (center, meters per pixel).
 * The user's own zooming and dragging (`by: 'user'`) never changes the step:
 * back out at the fit (`floorMpp`) but dragged off it, the step glides back.
 * The app's moves (a search, a pin, a route) may: B takes the 시도 now in the
 * middle, A or B zoomed in to a place is C, C or D zoomed out past its floor
 * steps back.
 */
export function settleAction(
  stage: MapStage, viewport: MapViewport, fitted: { center: LonLat; mpp: number } | null,
  by: 'app' | 'user' = 'app', floorMpp: number | null = null,
): SettleAction {
  const mpp = metersPerPixel(viewport);
  const center = viewportCenter(viewport);
  if (!Number.isFinite(mpp) || mpp <= 0) return { kind: 'none' };
  // (C before it knows its 시군구 takes the one it rests on, however it got there.)
  if (by === 'user' && !(stage.level === 'sgg' && !stage.code)) {
    if (!floorMpp || !fitted || mpp < floorMpp * FLOOR_REACHED) return { kind: 'none' };
    const lat = (center[1] * Math.PI) / 180;
    const dx = (center[0] - fitted.center[0]) * M_PER_DEG_LON_EQ * Math.cos(lat);
    const dy = (center[1] - fitted.center[1]) * M_PER_DEG_LAT;
    return Math.hypot(dx, dy) / mpp > REFIT_PX ? { kind: 'refit' } : { kind: 'none' };
  }
  // D stays on its 읍면동 wherever it's dragged; zoomed out past its floor it's C again.
  if (stage.level === 'dong') {
    return stage.floorMpp && mpp > stage.floorMpp * FLOOR_SLACK ? { kind: 'outToSgg' } : { kind: 'none' };
  }
  if (stage.level === 'sgg') {
    if (stage.floorMpp && mpp > stage.floorMpp * FLOOR_SLACK) return { kind: 'toSido', at: center };
    return { kind: 'refocusSgg', at: center };
  }
  // A and B can't be zoomed by hand: zoomed in this far, something moved
  // the map to a place (search, a pin, a route).
  if (fitted && mpp < fitted.mpp * DIVE_RATIO) return { kind: 'toSgg', at: center };
  if (stage.level === 'sido') return { kind: 'refocusSido', at: center };
  return { kind: 'none' };
}

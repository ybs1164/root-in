import { PART_TONES, SEAM_PX, type AreaShapes } from '../domain/adminAreas';
import type { PolygonRings } from '../domain/baseMap';

/**
 * The main map's layers, bottom to top: the page is water, land lies on it,
 * the split 읍면동 in the middle of the screen sit on it with one soft
 * shadow under the group, each 동 in one of three faint paper tones 7:2:1
 * (docs/plan-mainmap-style.md M9–M11, MZ draft). Neighborhood views add
 * parks and roads, with local streets and footpaths revealed as you zoom in.
 * Kept apart from the MapLibre class so the stack and its data can be tested
 * without a WebGL canvas.
 */
export type MapLayerId = 'area-cover' | 'base-land' | 'area-shadow' | 'area-parts' | 'area-seams' | 'base-parks' | 'base-roads' | 'area-mask';

export interface MapLayerSpec {
  id: MapLayerId;
  /** The GeoJSON source it draws. */
  source: string;
  type: 'fill' | 'line';
  /** The colour token it is painted in, and what to use where tokens can't be read. */
  token: string;
  fallback: string;
  /** Tokens by the feature's `tone` (the 동 tint). */
  tones?: string[];
}

/**
 * The pieces' tones, lightest first: the 7:2:1 tones use the first
 * `PART_TONES`; the main map's A, B and C shade by my pings across all four.
 */
export const TONE_TOKENS = Array.from({ length: PART_TONES + 1 }, (_, t) => `--map-tone-${t}`);

export const MAP_LAYERS: MapLayerSpec[] = [
  // Land everywhere, but only while there is no base map (none loaded yet, or
  // no tiles): the screen is never a blank sheet of water.
  { id: 'area-cover', source: 'area-cover', type: 'fill', token: '--map-land', fallback: '#e7ecf3' },
  { id: 'base-land', source: 'base-land', type: 'fill', token: '--map-land', fallback: '#e7ecf3' },
  // One soft shadow outside the split 동 taken as one shape (already cut to
  // the outside in the worker, so it is a plain fill).
  { id: 'area-shadow', source: 'area-drop', type: 'fill', token: '--map-drop', fallback: '#262d48' },
  // Translucent, so a river running through a 동 still shows as water.
  { id: 'area-parts', source: 'area-parts', type: 'fill', token: '--map-tint', fallback: 'rgba(108, 144, 216, 0.12)', tones: TONE_TOKENS },
  // A, B and C (AreaShapes.seams): the lines between the touching parts, in
  // the land colour and the same width at any zoom (a gap cut into the
  // shapes would widen as the step is zoomed). Elsewhere width 0.
  { id: 'area-seams', source: 'area-parts', type: 'line', token: '--map-land', fallback: '#e7ecf3' },
  { id: 'base-parks', source: 'base-parks', type: 'fill', token: '--map-park', fallback: '#b9d4c0' },
  { id: 'base-roads', source: 'base-roads', type: 'line', token: '--map-road', fallback: '#f6f7fb' },
  // The main map's steps show only their own land: the page colour over the rest (AreaShapes.mask).
  { id: 'area-mask', source: 'area-mask', type: 'fill', token: '--map-open-sea', fallback: '#ffffff' },
];

/** How strong the hard shadow is. */
export const SHADOW = { opacity: 0.14 };

/** The page under everything: the sea, plain white (2026-12-08, the main map's steps). */
export const WATER_TOKEN = { token: '--map-open-sea', fallback: '#ffffff' };

const WORLD: GeoJSON.Polygon = {
  type: 'Polygon',
  coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]],
};

const polygons = (list: PolygonRings[], tones?: number[], width = 0): GeoJSON.Feature[] =>
  list.map((rings, i) => ({ type: 'Feature', properties: { tone: tones?.[i] ?? 0, width }, geometry: { type: 'Polygon', coordinates: rings } }));
const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });

/** What a source draws for these shapes. */
export function mapSourceData(source: string, areas: AreaShapes | null): GeoJSON.FeatureCollection {
  const base = areas?.base;
  switch (source) {
    case 'area-cover':
      return collection(areas && !base ? [{ type: 'Feature', properties: {}, geometry: WORLD }] : []);
    case 'base-land':
      return collection(polygons(base?.land ?? []));
    case 'base-parks':
      return collection(polygons(base?.parks ?? []));
    case 'base-roads':
      return collection((base?.roads ?? []).map((road) => ({ type: 'Feature', properties: { width: road.width },
        geometry: { type: 'LineString', coordinates: road.path } })));
    case 'area-outline':
      return collection(polygons(areas?.partsOutline ?? []));
    case 'area-drop':
      return collection(polygons(areas?.partsDrop ?? []));
    case 'area-mask':
      return collection(polygons(areas?.mask ?? []));
    case 'area-parts':
      return collection(polygons(areas?.parts ?? [], areas?.partTones, areas?.seams ? SEAM_PX : 0));
    default:
      return collection([]);
  }
}

/** Sources whose data comes from the base map (re-sent only when it changes). */
export const BASE_SOURCES = ['area-cover', 'base-land', 'base-parks', 'base-roads'];
/**
 * Sources whose data comes from the admin areas. The neighbouring areas
 * (`others`) are not drawn: they are just land (2026-10-20 decision, §6-1),
 * and a filled 동 would cover the river running through it.
 */
export const AREA_SOURCES = ['area-cover', 'area-drop', 'area-parts', 'area-mask'];

/**
 * How many land polygons the Kakao map gets at most: there, every polygon is
 * an SDK object (SVG), and their number is what panning costs. MapLibre
 * draws them all.
 */
export const KAKAO_LAND_LIMIT = 200;

/** How much of the map a polygon covers (its outer ring's box, in degrees²): enough to rank them. */
function boxArea(rings: PolygonRings): number {
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (const [x, y] of rings[0] ?? []) {
    west = Math.min(west, x); east = Math.max(east, x);
    south = Math.min(south, y); north = Math.max(north, y);
  }
  return Math.max(0, east - west) * Math.max(0, north - south);
}

/** The base map's land as the Kakao map draws it: the biggest polygons, within the limit. */
export function pickKakaoLand(base: AreaShapes['base'], limit = KAKAO_LAND_LIMIT): PolygonRings[] {
  const land = base?.land ?? [];
  if (land.length <= limit) return land;
  return land.map((rings) => ({ rings, area: boxArea(rings) })).sort((a, b) => b.area - a.area).slice(0, limit).map((p) => p.rings);
}

import * as clipperNs from 'clipper-lib';
import type { PolygonRings } from './baseMap';
import type { BaseShapes } from './baseShapes';
import { metersPerPixel, type Bbox, type LonLat, type MapViewport, type Ring } from './districtMap';
import { smoothClosed } from './curves';
import { screenProjection } from './districtRendering';

const ClipperLib = ((clipperNs as unknown as { default?: typeof clipperNs }).default ?? clipperNs) as typeof clipperNs;

/** One administrative area (시도, 시군구 or 읍면동) as a multipolygon. */
export interface AdminArea {
  code: string;
  name: string;
  bbox: Bbox;
  polygons: PolygonRings[];
}

/**
 * What the map shows: the main area at the screen center split into its
 * sub-areas, and only whole neighboring areas around it.
 */
export interface AreaMap {
  /** e.g. 역삼1동 close up, 강남구 at district scale, 경기도 zoomed out. */
  focus: { code: string; name: string };
  /** Further areas of the same level in the focus range, split too; `parts` has theirs. */
  alsoFocus?: { code: string; name: string }[];
  /** Sub-areas of the focus (구획 of a 읍면동, 읍면동 of a 시군구, 시군구 of a 시도). */
  parts: AdminArea[];
  /** Neighbors drawn as single shapes; their insides are omitted. */
  others: AdminArea[];
  /**
   * The main map's A, B and C (domain/mapStage.ts `heatLevels`): each part's
   * tone by how many of my pings are in it (part code → 0…3), instead of the
   * 7:2:1 tones.
   */
  heat?: Record<string, number>;
  /**
   * The main map's steps: only these parts show, everything around them
   * (neighbours, land, water) is hidden under `AreaShapes.mask`.
   */
  alone?: boolean;
  /**
   * The main map's A, B and C (drawn once, for the step's fit, then zoomed):
   * the parts touch, and the lines between them are drawn by the map as
   * `SEAM_PX` lines, the same width at any zoom (`AreaShapes.seams`).
   */
  seams?: boolean;
}

/** Which area a drawn polygon belongs to, for its name label. */
export interface AreaTag {
  /** Polygons sharing a key get one label (a 읍면동's sections share the 읍면동's). */
  key: string;
  name: string;
}

/** An area's name, placed inside its drawn shape. */
export interface AreaLabel {
  key: string;
  name: string;
  at: LonLat;
  /** A sub-area of the focus (drawn darker) rather than a whole neighbor. */
  part: boolean;
}

/** Screen-ready shapes after gaps and squared-off outlines (lon/lat rings). */
export interface AreaShapes {
  parts: PolygonRings[];
  others: PolygonRings[];
  /** The focused area and the map bearing that shows it most like a rectangle. */
  focus?: { code: string; bearing: number };
  /** Index-aligned with `parts` / `others`; only kept where labels are placed. */
  partTags?: AreaTag[];
  otherTags?: AreaTag[];
  labels?: AreaLabel[];
  /** Index-aligned with `parts`: which of `PART_TONES` tones each is drawn in (neighbours differ, M11). */
  partTones?: number[];
  /** The parts as one silhouette, gaps closed. */
  partsOutline?: PolygonRings[];
  /** Its shadow: the silhouette moved right and down by `DROP_PX`, less the silhouette itself (screen px, so the fill never darkens the 동). */
  partsDrop?: PolygonRings[];
  /**
   * With `AreaMap.alone`: the page colour over everything but the parts
   * (and a margin for their shadow) — a world-sized polygon with the parts
   * cut out, and enclaves of other areas filled back in.
   */
  mask?: PolygonRings[];
  /** Water, land, parks and roads for the same region (docs/plan-mainmap-style.md M2); missing where the base map didn't load. */
  base?: BaseShapes;
  /** With `AreaMap.seams`: draw each part's edge as a `SEAM_PX` line in the land colour (the gaps between them). */
  seams?: boolean;
}

/**
 * Above this scale (meters per CSS pixel) the focus is a 시도 split into
 * 시군구; below it a 시군구 split into 읍면동. 120 m/px is a phone screen
 * about 45km wide, where 읍면동 would shrink to a few pixels.
 */
export const SIDO_FOCUS_MIN_MPP = 120;
/**
 * Above `SIDO_FOCUS_MIN_MPP` a 시도 is split into its 시군구; closer in, the
 * 시군구 are split into 읍면동, and that is as fine as the map gets at any
 * zoom (docs/plan-mainmap-style.md M9 — the finer road-cut pieces were too
 * many layers for a map that is only a stage for the pins).
 */
export type FocusLevel = 'sido' | 'sgg';
export function focusLevel(viewport: MapViewport): FocusLevel {
  return metersPerPixel(viewport) >= SIDO_FOCUS_MIN_MPP ? 'sido' : 'sgg';
}

/** All focused areas of a map as one key (also tells two maps with different foci apart). */
export const areaFocusKey = (map: AreaMap) => [map.focus, ...(map.alsoFocus ?? [])].map((f) => f.code).join('+');

/**
 * Sections, blocks and walk pieces (codes `<동>-<n>…`) have no names of their
 * own: every piece of a 읍면동, split or whole, shares its one label.
 */
const areaTag = (area: AdminArea): AreaTag => ({ key: area.code.split('-')[0], name: area.name });

export const bboxCenter =(b: Bbox): LonLat => [(b.west + b.east) / 2, (b.south + b.north) / 2];

/**
 * The middle of the part of the map nothing covers. On a phone the pin
 * screen's sheet hides the top half, so the plain center would pick an area
 * the user can't see. Linear in latitude: close enough to pick an area.
 */
export function visibleCenter(
  bounds: Bbox,
  size: { width: number; height: number },
  cover: { top: number; right: number; bottom: number; left: number },
): LonLat {
  if (!(size.width > 0 && size.height > 0)) return bboxCenter(bounds);
  const clamp = (v: number) => Math.min(Math.max(v, 0), 1);
  const fx = clamp((cover.left + (size.width - cover.left - cover.right) / 2) / size.width);
  const fy = clamp((cover.top + (size.height - cover.top - cover.bottom) / 2) / size.height);
  return [bounds.west + (bounds.east - bounds.west) * fx, bounds.north - (bounds.north - bounds.south) * fy];
}
export const bboxOverlaps = (a: Bbox, b: Bbox) => a.west < b.east && a.east > b.west && a.south < b.north && a.north > b.south;

/** Share of the uncovered screen (each way) around its middle that counts as the focus range. */
export const FOCUS_RANGE_RATIO = 0.4;
/** More foci than this would make one drawing too slow; the ones nearest the middle win. */
export const MAX_FOCI = 4;

/**
 * The middle `ratio` of the part of the map nothing covers (same coordinates
 * as `visibleCenter`): areas reaching into it get split, not just the one
 * under a single point.
 */
export function visibleRange(
  bounds: Bbox,
  size: { width: number; height: number },
  cover: { top: number; right: number; bottom: number; left: number },
  ratio = FOCUS_RANGE_RATIO,
): Bbox {
  const [cx, cy] = visibleCenter(bounds, size, cover);
  if (!(size.width > 0 && size.height > 0)) return { west: cx, east: cx, south: cy, north: cy };
  const free = (total: number, a: number, b: number) => Math.max(total - a - b, 0) / total;
  const halfW = ((bounds.east - bounds.west) * free(size.width, cover.left, cover.right) * ratio) / 2;
  const halfH = ((bounds.north - bounds.south) * free(size.height, cover.top, cover.bottom) * ratio) / 2;
  return { west: cx - halfW, east: cx + halfW, south: cy - halfH, north: cy + halfH };
}

/**
 * The areas that reach into `range`, the one under its middle first and then
 * by distance from it. Found by sampling a grid of points over the range, so
 * a sliver thinner than a grid step can be missed. Over sea, the nearest area
 * to the middle, as `areaAt`.
 */
export function areasInRange(areas: AdminArea[], range: Bbox, max = MAX_FOCI): AdminArea[] {
  const center = bboxCenter(range);
  const first = areaAt(areas, center);
  if (!first) return [];
  const found = new Map<AdminArea, number>([[first, 0]]);
  const steps = 4;
  const kx = Math.cos((center[1] * Math.PI) / 180);
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) {
      const point: LonLat = [range.west + ((range.east - range.west) * i) / steps, range.south + ((range.north - range.south) * j) / steps];
      const hit = areas.find((a) => areaContains(a, point));
      if (!hit) continue;
      const d = ((point[0] - center[0]) * kx) ** 2 + (point[1] - center[1]) ** 2;
      if (d < (found.get(hit) ?? Infinity)) found.set(hit, d);
    }
  }
  return [...found].sort((a, b) => a[1] - b[1]).slice(0, max).map(([area]) => area);
}

const inRing = ([x, y]: LonLat, ring: Ring): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};

export function areaContains(area: AdminArea, point: LonLat): boolean {
  const [x, y] = point;
  if (x < area.bbox.west || x > area.bbox.east || y < area.bbox.south || y > area.bbox.north) return false;
  return area.polygons.some(([outer, ...holes]) => inRing(point, outer) && !holes.some((h) => inRing(point, h)));
}

/**
 * The area under the point; over sea or a river mouth, the nearest one so the
 * map still has a focus. Distance is to vertices — plenty for picking.
 */
export function areaAt(areas: AdminArea[], point: LonLat): AdminArea | null {
  const hit = areas.find((a) => areaContains(a, point));
  if (hit) return hit;
  const kx = Math.cos((point[1] * Math.PI) / 180);
  let best: AdminArea | null = null;
  let bestD = Infinity;
  for (const area of areas) {
    for (const [outer] of area.polygons) {
      for (const [x, y] of outer) {
        const d = ((x - point[0]) * kx) ** 2 + (y - point[1]) ** 2;
        if (d < bestD) {
          bestD = d;
          best = area;
        }
      }
    }
  }
  return best;
}

/** Gap on each side of an area edge, so neighbors sit 2×GAP apart (thin: the four tones tell them apart too, M11). */
const GAP_PX = 1.5;
/** `AreaMap.seams`: the line between touching parts, as wide as two gaps. */
export const SEAM_PX = 2 * GAP_PX;
/**
 * With seams the parts' own gap is none, and the minimum gap a sliver (it
 * only keeps them from overlapping): a gap cut into the shapes would widen
 * as the step is zoomed.
 */
const SEAM_MIN_GAP_PX = 0.05;
/** With seams: how far (px) a part reaches into the holes its rounding left at a junction. */
const SEAM_FILL_PX = 8;
// Clipper works on integers: hundredths of a pixel.
const SCALE = 100;
/**
 * The narrowest gap allowed anywhere. Where three areas meet, or a tiny area
 * is cut small, the shapes can still come close; each
 * one then gives way along its neighbor's outline grown by this.
 */
const MIN_GAP_PX = 2.5;
// Sharp corners: a miter join keeps a corner pointed after shrinking and
// growing back. The limit (× offset) only blunts needle-thin spikes.
const MITER_LIMIT = 4;
/**
 * Largest gap (px) between a rounded join's arc and its chord. Every later
 * step works on these vertices: at 0.25px a round offset made so many that
 * shaping a district screen took seconds.
 */
const ARC_TOLERANCE_PX = 0.5;
/**
 * Source outlines are far more detailed than the screen when zoomed out;
 * detail below this (px) is dropped before any shaping. Small next to the
 * smoothing below, so both sides of a shared border still end up alike.
 */
const INPUT_TOLERANCE_PX = 1.5;
/**
 * Each area is closed and opened by this much (px) before its gap is cut
 * (docs/plan-mainmap-style.md M10): notches and teeth from a border that
 * follows every street, and spikes thinner than twice this, smooth away, and
 * the corners come out round — calm, blobby districts as on simplified and
 * illustrated city maps, instead of a jagged mosaic.
 */
const SMOOTH_PX = 4;
/** Before the curve is drawn through it, the outline keeps only detail above this (px). */
const CURVE_SIMPLIFY_PX = 2.5;
/** The curve is sampled about this often (px). */
const CURVE_STEP_PX = 3;

type Pt = clipperNs.IntPoint;

const distToSegment = (p: Pt, a: Pt, b: Pt): number => {
  const dx = b.X - a.X, dy = b.Y - a.Y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.X - a.X, p.Y - a.Y);
  const t = Math.min(Math.max(((p.X - a.X) * dx + (p.Y - a.Y) * dy) / len2, 0), 1);
  return Math.hypot(p.X - (a.X + t * dx), p.Y - (a.Y + t * dy));
};

/** Douglas–Peucker on an open run of points, keeping both ends. */
function simplifyRun(pts: Pt[], tolerance: number): Pt[] {
  if (pts.length <= 2) return pts;
  let index = 0, worst = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToSegment(pts[i], pts[0], pts[pts.length - 1]);
    if (d > worst) { worst = d; index = i; }
  }
  if (worst <= tolerance) return [pts[0], pts[pts.length - 1]];
  return [...simplifyRun(pts.slice(0, index + 1), tolerance).slice(0, -1), ...simplifyRun(pts.slice(index), tolerance)];
}

/** Two far-apart indexes of a closed path, so a split doesn't depend on where the ring starts. */
function splitPoints(path: clipperNs.Path): [number, number] {
  const farthestFrom = (from: Pt) => {
    let index = 0, far = -1;
    path.forEach((q, i) => {
      const d = Math.hypot(q.X - from.X, q.Y - from.Y);
      if (d > far) { far = d; index = i; }
    });
    return index;
  };
  const b = farthestFrom(path[0]);
  const a = farthestFrom(path[b]);
  return a < b ? [a, b] : [b, a];
}

/** Douglas–Peucker on a closed path (see `splitPoints`). */
function simplifyClosed(path: clipperNs.Path, tolerancePx: number): clipperNs.Path {
  if (path.length <= 4) return path;
  const [lo, hi] = splitPoints(path);
  const tol = tolerancePx * SCALE;
  const first = simplifyRun(path.slice(lo, hi + 1), tol);
  const second = simplifyRun([...path.slice(hi), ...path.slice(0, lo + 1)], tol);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

type XY = [number, number];
function convexHull(points: XY[]): XY[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: XY[]) => {
    const out: XY[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/**
 * The map bearing (degrees, within ±45°) that turns the areas' smallest
 * enclosing rectangle square to the screen, so the area looks as much like a
 * rectangle as it can. Rotating calipers on the convex hull: the smallest
 * rectangle has a side along one hull edge.
 */
export function rectangleBearing(polygons: PolygonRings[]): number {
  const points = polygons.flatMap(([outer]) => outer);
  if (points.length < 3) return 0;
  const lat0 = points.reduce((sum, p) => sum + p[1], 0) / points.length;
  const kx = Math.cos((lat0 * Math.PI) / 180);
  const hull = convexHull(points.map(([x, y]): XY => [x * kx, y]));
  if (hull.length < 3) return 0;
  let bestArea = Infinity, bestAngle = 0;
  for (let i = 0; i < hull.length; i++) {
    const [x1, y1] = hull[i];
    const [x2, y2] = hull[(i + 1) % hull.length];
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const c = Math.cos(angle), sn = Math.sin(angle);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [x, y] of hull) {
      const u = x * c + y * sn, v = -x * sn + y * c;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u);
      minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < bestArea - 1e-12) { bestArea = area; bestAngle = angle; }
  }
  // A side at math angle φ (counterclockwise from east) lies level on screen
  // at bearing -φ; every quarter turn of that squares the rectangle too, so
  // take the one nearest to north-up.
  let bearing = ((((-bestAngle * 180) / Math.PI) % 90) + 90) % 90;
  if (bearing > 45) bearing -= 90;
  return Math.round(bearing * 10) / 10 || 0;
}

/**
 * Each area is drawn as its own outline, smoothed (`SMOOTH_PX`) and inset by
 * the gap, the same width on every side. Neighbors share their border; outside areas are first cut along the
 * focus's outline, since the two come from different boundary files. Done in
 * screen pixels so the look holds at every zoom.
 */
/** How far past the screen edges shapes are drawn (× screen width, px). */
const RENDER_PAD_RATIO = 0.5;
const renderPadPx = (widthPx: number) => Math.max(widthPx, 200) * RENDER_PAD_RATIO;
/** Shapes are cut off where the drawn area ends; a screen this far inside the edge never shows it. */
const WINDOW_MARGIN_PX = 8;

/**
 * The lon/lat box a render of `viewport` covers with finished shapes: as
 * long as the screen stays inside it (and the zoom stays about the same) the
 * same shapes can be shown without redrawing them.
 */
export function areaRenderWindow(viewport: MapViewport): Bbox {
  const projection = screenProjection(viewport);
  const { bounds, widthPx } = viewport;
  const inset = (renderPadPx(widthPx) - WINDOW_MARGIN_PX) * SCALE;
  const top = projection.project([bounds.west, bounds.north]).Y;
  const bottom = projection.project([bounds.west, bounds.south]).Y;
  const [west, lowLat] = projection.unproject({ X: -inset, Y: Math.min(top, bottom) - inset });
  const [east, highLat] = projection.unproject({ X: widthPx * SCALE + inset, Y: Math.max(top, bottom) + inset });
  return { west, east, south: Math.min(lowLat, highLat), north: Math.max(lowLat, highLat) };
}

/**
 * Rounded shapes of areas that fit on screen, kept between renders: the same
 * area at about the same zoom comes out the same wherever the screen is, so
 * zooming back or moving to the next area skips the slow shaping for it.
 * Only areas wholly inside the drawn region are kept (a shape cut at the
 * region's edge depends on where the screen was). Lon/lat, before the
 * minimum gap, which depends on the neighbors drawn with it.
 */
export class AreaShapeCache {
  private entries = new Map<string, LonLat[][]>();

  constructor(private readonly limit = 4000) {}

  get(key: string): LonLat[][] | undefined {
    const hit = this.entries.get(key);
    if (hit) {
      // Least recently used goes first.
      this.entries.delete(key);
      this.entries.set(key, hit);
    }
    return hit;
  }

  set(key: string, paths: LonLat[][]): void {
    this.entries.delete(key);
    this.entries.set(key, paths);
    if (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value as string);
  }
}

/**
 * Cached shapes are reused within a quarter zoom step (as a power of two) of
 * the one they were drawn at, the same drift the renderer allows before
 * redrawing at all.
 */
const CACHE_STEPS_PER_ZOOM = 4;

const boxOf = (paths: clipperNs.Paths) => {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const path of paths) for (const q of path) {
    b.minX = Math.min(b.minX, q.X); b.maxX = Math.max(b.maxX, q.X);
    b.minY = Math.min(b.minY, q.Y); b.maxY = Math.max(b.maxY, q.Y);
  }
  return b;
};
type Box = ReturnType<typeof boxOf>;
const touches = (a: Box, b: Box, reach = 0) =>
  a.minX - reach < b.maxX && b.minX < a.maxX + reach && a.minY - reach < b.maxY && b.minY < a.maxY + reach;
const validViewport = ({ bounds, widthPx }: MapViewport) => widthPx > 0 && bounds.east > bounds.west && bounds.north > bounds.south;
type Shaped = { part: boolean; tag: AreaTag; paths: clipperNs.Paths };

/** Shared by the full render and the draft: one screen's projection and Clipper helpers. */
function screenTools(map: AreaMap, viewport: MapViewport, cache?: AreaShapeCache) {
  const { bounds, widthPx } = viewport;
  const projection = screenProjection(viewport);
  // Areas far larger than the screen are cut down first; the cut edge lies
  // off-screen, beyond the padding, so its rounded corners never show.
  const pad = renderPadPx(widthPx) * SCALE;
  const top = projection.project([bounds.west, bounds.north]).Y;
  const bottom = projection.project([bounds.west, bounds.south]).Y;
  const [minY, maxY] = [Math.min(top, bottom), Math.max(top, bottom)];
  const screenBox: Box = { minX: -pad, minY: minY - pad, maxX: widthPx * SCALE + pad, maxY: maxY + pad };
  const screen = [
    { X: screenBox.minX, Y: screenBox.minY },
    { X: screenBox.maxX, Y: screenBox.minY },
    { X: screenBox.maxX, Y: screenBox.maxY },
    { X: screenBox.minX, Y: screenBox.maxY },
  ];
  const toRing = (path: clipperNs.Path): Ring => {
    const ring = path.map((p) => projection.unproject(p));
    ring.push(ring[0]);
    return ring;
  };
  const offset = (paths: clipperNs.Paths, delta: number, sharp = false): clipperNs.Paths => {
    const co = new ClipperLib.ClipperOffset(MITER_LIMIT, ARC_TOLERANCE_PX * SCALE);
    co.AddPaths(paths, sharp ? ClipperLib.JoinType.jtMiter : ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
    const out: clipperNs.Paths = [];
    co.Execute(out, delta * SCALE);
    return out;
  };
  const project = (area: AdminArea): clipperNs.Paths => area.polygons.flatMap((rings) => {
    const paths = rings.map((ring) => ring.slice(0, -1).map((p) => projection.project(p)));
    return paths.map((projected, i) => {
      const path = simplifyClosed(projected, INPUT_TOLERANCE_PX);
      if (ClipperLib.Clipper.Orientation(path) !== (i === 0)) path.reverse();
      return path;
    });
  });
  const boolean = (type: number, subject: clipperNs.Paths, against: clipperNs.Paths): clipperNs.Paths => {
    const clip = new ClipperLib.Clipper();
    clip.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
    clip.AddPaths(against, ClipperLib.PolyType.ptClip, true);
    const out: clipperNs.Paths = [];
    clip.Execute(type, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    return out;
  };
  /**
   * The area cut down to the drawn region (which also cleans up its outline),
   * and whether it fit without cutting.
   */
  const visibleOf = (area: AdminArea) => {
    const paths = project(area);
    const box = boxOf(paths);
    const whole = box.minX >= screenBox.minX && box.maxX <= screenBox.maxX && box.minY >= screenBox.minY && box.maxY <= screenBox.maxY;
    return { paths: boolean(ClipperLib.ClipType.ctIntersection, paths, [screen]), whole };
  };
  const zoomStep = Math.round(Math.log2((bounds.east - bounds.west) / widthPx) * CACHE_STEPS_PER_ZOOM);
  // Neighbors give way to the focus, so their shapes depend on which area that is.
  const cacheKey = (area: AdminArea, part: boolean) => `${zoomStep}:${map.seams ? 's' : ''}${part ? 'p' : `o${areaFocusKey(map)}`}:${area.code}`;
  const cached = (area: AdminArea, part: boolean): clipperNs.Paths | undefined =>
    cache?.get(cacheKey(area, part))?.map((path) => path.map((p) => projection.project(p)));
  const remember = (area: AdminArea, part: boolean, paths: clipperNs.Paths) =>
    cache?.set(cacheKey(area, part), paths.map((path) => path.map((p) => projection.unproject(p))));
  const rings = (paths: clipperNs.Paths): PolygonRings[] => {
    const opened = paths;
    // Rebuild outer/hole nesting from orientation.
    const polygons: PolygonRings[] = [];
    for (const path of opened) {
      if (ClipperLib.Clipper.Orientation(path)) polygons.push([toRing(path)]);
    }
    for (const path of opened) {
      if (ClipperLib.Clipper.Orientation(path)) continue;
      const hole = toRing(path);
      const owner = polygons.find(([outer]) => inRing(hole[0], outer));
      owner?.push(hole);
    }
    return polygons;
  };
  /** Every part first, then every neighbor, each shaped by `shape`. */
  const shapeAll = (shape: (area: AdminArea, part: boolean) => clipperNs.Paths): Shaped[] => [
    ...map.parts.map((a) => ({ part: true, tag: areaTag(a), paths: shape(a, true) })),
    ...map.others.map((a) => ({ part: false, tag: areaTag(a), paths: shape(a, false) })),
  ].filter((s) => s.paths.length);
  const finish = (shaped: Shaped[], extra: { tones?: number[]; outline?: clipperNs.Paths; drop?: clipperNs.Paths; shown?: clipperNs.Paths } = {}): AreaShapes => {
    const collect = (part: boolean) => {
      const polygons: PolygonRings[] = [];
      const tags: AreaTag[] = [];
      const tones: number[] = [];
      shaped.forEach((s, i) => {
        if (s.part !== part) return;
        // The main map's A, B and C: each piece's ping shade (no pings: the
        // base tone); elsewhere the neighbour-differing tones, which (with
        // the gaps) tell the areas apart.
        const tone = map.heat ? (map.heat[s.tag.key] ?? 0) : (extra.tones?.[i] ?? 0);
        for (const polygon of rings(s.paths)) {
          polygons.push(polygon);
          tags.push(s.tag);
          tones.push(tone);
        }
      });
      return { polygons, tags, tones };
    };
    const parts = collect(true);
    const others = collect(false);
    return {
      parts: parts.polygons,
      others: others.polygons,
      partTags: parts.tags,
      otherTags: others.tags,
      partTones: parts.tones,
      ...(map.seams ? { seams: true } : {}),
      ...(extra.outline ? { partsOutline: rings(extra.outline) } : {}),
      ...(extra.drop ? { partsDrop: rings(extra.drop) } : {}),
      // The mask's hole: the smooth silhouette and its shadow where there is
      // one (a plain offset of the parts kept their every jag, plain to see zoomed in).
      ...(map.alone ? { mask: maskOf(rings(extra.shown ?? offset(shaped.flatMap((sh) => (sh.part ? sh.paths : [])), MASK_PX))) } : {}),
      // From the source outlines, so it doesn't depend on the current zoom.
      focus: { code: map.focus.code, bearing: rectangleBearing(map.parts.flatMap((a) => a.polygons)) },
    };
  };
  return { offset, project, boolean, visibleOf, cached, remember, shapeAll, finish };
}

/** A split area smaller than a square this wide (px) joins its neighbour (amalgamation). */
const MERGE_BELOW_PX = 22;

/**
 * Which small parts join which neighbour: each part under `MERGE_BELOW_PX`²
 * goes to the part its outline touches most (a bigger one if any touches),
 * measured by how much of the neighbour lies within a few pixels of it. A
 * small part that touches none stays on its own.
 */
function amalgamate(
  parts: AdminArea[],
  visibleOf: (area: AdminArea) => { paths: clipperNs.Paths },
  offset: (paths: clipperNs.Paths, delta: number) => clipperNs.Paths,
  boolean: (type: number, subject: clipperNs.Paths, against: clipperNs.Paths) => clipperNs.Paths,
) {
  const absorbs = new Map<AdminArea, AdminArea[]>();
  const absorbed = new Set<AdminArea>();
  if (parts.length < 2) return { absorbs, absorbed };
  const areaOf = (paths: clipperNs.Paths) => Math.abs(paths.reduce((sum, path) => sum + ClipperLib.Clipper.Area(path), 0)) / (SCALE * SCALE);
  const visible = new Map(parts.map((a) => [a, visibleOf(a).paths]));
  const size = new Map(parts.map((a) => [a, areaOf(visible.get(a)!)]));
  const limit = MERGE_BELOW_PX * MERGE_BELOW_PX;
  const small = parts.filter((a) => size.get(a)! > 0 && size.get(a)! < limit);
  const boxes = new Map(parts.map((a) => [a, boxOf(visible.get(a)!)]));
  for (const area of small.sort((a, b) => size.get(a)! - size.get(b)!)) {
    const near = offset(visible.get(area)!, 3);
    const nearBox = boxOf(near);
    let best: AdminArea | null = null;
    let bestScore = 0;
    for (const other of parts) {
      if (other === area || absorbed.has(other) || !touches(boxes.get(other)!, nearBox)) continue;
      const contact = areaOf(boolean(ClipperLib.ClipType.ctIntersection, near, visible.get(other)!));
      // Prefer a part big enough to stay; among those, the longest contact.
      const score = contact + (size.get(other)! >= limit ? limit * 4 : 0);
      if (contact > 0 && score > bestScore) { best = other; bestScore = score; }
    }
    if (!best) continue;
    // A small part that already took others in hands them on with itself.
    const own = absorbs.get(area) ?? [];
    absorbs.delete(area);
    absorbs.set(best, [...(absorbs.get(best) ?? []), area, ...own]);
    absorbed.add(area);
  }
  return { absorbs, absorbed };
}

export function renderAreaMap(map: AreaMap, viewport: MapViewport, cache?: AreaShapeCache): AreaShapes {
  if (!validViewport(viewport)) return { parts: [], others: [] };
  const { offset, project, boolean, visibleOf, cached, remember, shapeAll, finish } = screenTools(map, viewport, cache);
  // With seams the parts touch (the map draws the lines between them).
  const gap = map.seams ? 0 : GAP_PX;
  const minGap = map.seams ? SEAM_MIN_GAP_PX : MIN_GAP_PX;
  // The focus and its neighbors come from different boundary files whose
  // shared borders don't quite match; neighbors give way to the focus.
  // Worked out only once a neighbor isn't cached.
  let focusOutline: { paths: clipperNs.Paths; boxes: Box[] } | null = null;
  const focusPieces = () => {
    if (!focusOutline) {
      const paths = boolean(ClipperLib.ClipType.ctUnion, map.parts.flatMap(project), []);
      focusOutline = { paths, boxes: paths.map((path) => boxOf([path])) };
    }
    return focusOutline;
  };
  const shapeVisible = (fromSource: clipperNs.Paths, part: boolean): clipperNs.Paths => {
    let visible = fromSource;
    if (!part) {
      // Only the focus outline's pieces (and holes) that reach this area: a
      // coast's hundreds of islands made every neighbor's cut slow.
      const focus = focusPieces();
      const visibleBox = boxOf(visible);
      const cut = focus.paths.filter((_, k) => touches(focus.boxes[k], visibleBox));
      if (cut.length) visible = boolean(ClipperLib.ClipType.ctDifference, visible, cut);
    }
    if (visible.length === 0) return [];
    // Smoothed (close, then open: notches fill, spikes go, corners round),
    // then inset by the gap, cut last so it is the same width all round. An
    // area too small to survive the opening keeps its closed shape: a tiny
    // 동 is still a place on the map.
    const closed = offset(offset(visible, SMOOTH_PX), -SMOOTH_PX);
    const opened = offset(offset(closed, -SMOOTH_PX), SMOOTH_PX);
    const inset = gap ? offset(opened.length ? opened : closed, -gap) : (opened.length ? opened : closed);
    const shape = inset.length ? inset : opened.length ? opened : closed;
    // One continuous curve through the simplified outline (M11), cleaned of
    // any tiny self-crossing the curve makes at a tight bend.
    const curved = shape.map((path) => smoothClosed(simplifyClosed(path, CURVE_SIMPLIFY_PX), CURVE_STEP_PX * SCALE));
    return ClipperLib.Clipper.SimplifyPolygons(curved, ClipperLib.PolyFillType.pftNonZero);
  };
  // Amalgamation (M11): a split area too small to read on this screen joins
  // the neighbour it touches most, so the mosaic is of like-sized pieces.
  const { absorbs, absorbed } = amalgamate(map.parts, visibleOf, offset, boolean);
  const shaped = shapeAll((area, part) => {
    if (part && absorbed.has(area)) return [];
    const extra = part ? absorbs.get(area) : undefined;
    if (extra) {
      const own = visibleOf(area).paths;
      const joined = boolean(ClipperLib.ClipType.ctUnion, [...own, ...extra.flatMap((a) => visibleOf(a).paths)], []);
      // Grown together across their shared border before the gap is cut.
      return shapeVisible(offset(offset(joined, gap + 1), -(gap + 1)), part);
    }
    const hit = cached(area, part);
    if (hit) return hit;
    const { paths, whole } = visibleOf(area);
    const result = shapeVisible(paths, part);
    if (whole) remember(area, part, result);
    return result;
  });
  // Enforce the minimum gap: each shape gives way to the ones before it
  // (the focus's own parts first). Only nearby shapes are checked, and each
  // shape is grown once, when it is final: growing every neighbor again for
  // each shape was most of the time on a district screen.
  const reach = minGap * SCALE;
  const boxes = shaped.map((s) => boxOf(s.paths));
  const grown: (clipperNs.Paths | undefined)[] = [];
  for (let i = 1; i < shaped.length; i++) {
    const near = shaped.slice(0, i).flatMap((_, j) => (touches(boxes[j], boxes[i], reach) ? [j] : []));
    if (!near.length) continue;
    // Growing the union equals the union of each grown shape.
    const keepOff = near.flatMap((j) => (grown[j] ??= offset(shaped[j].paths, minGap)));
    shaped[i].paths = boolean(ClipperLib.ClipType.ctDifference, shaped[i].paths, keepOff);
  }
  const partIndexes = shaped.flatMap((s, i) => (s.part ? [i] : []));
  const areaOf = (paths: clipperNs.Paths) => Math.abs(paths.reduce((sum, path) => sum + ClipperLib.Clipper.Area(path), 0));
  // Neighbouring parts: within a little more than the gap of each other.
  const near = (i: number, j: number) =>
    touches(boxes[i], boxes[j], (2 * GAP_PX + 1) * SCALE) &&
    boolean(ClipperLib.ClipType.ctIntersection, offset(shaped[i].paths, 2 * GAP_PX + 1), shaped[j].paths).length > 0;
  const neighbours = new Map(partIndexes.map((i) => [i, partIndexes.filter((j) => j !== i && near(i, j))]));
  const middle = screenProjection(viewport).project(bboxCenter(viewport.bounds));
  const tones = toneParts(partIndexes.map((i) => {
    const box = boxes[i];
    return { index: i, key: shaped[i].tag.key, area: areaOf(shaped[i].paths), at: { X: (box.minX + box.maxX) / 2, Y: (box.minY + box.maxY) / 2 } };
  }), neighbours, middle);
  // The split parts as one silhouette (their gaps closed), for the shadow round them.
  // (With seams also the holes each part's rounding left where three meet.)
  const bridge = map.seams ? SEAM_FILL_PX : 2 * GAP_PX;
  // Small holes left where three gaps meet would each cast a ring of shadow
  // (dark dots at the junctions): only holes a real place could be are kept.
  const outline = offset(offset(partIndexes.flatMap((i) => shaped[i].paths), bridge), -bridge)
    .filter((path) => ClipperLib.Clipper.Orientation(path) || Math.abs(ClipperLib.Clipper.Area(path)) > (OUTLINE_HOLE_PX * SCALE) ** 2);
  if (map.seams) {
    // The holes inside the silhouette go to the part next to them (the
    // first to reach each), so the parts tile it: a hole would show as a
    // blot of land colour, widening as the step is zoomed.
    let holes = boolean(ClipperLib.ClipType.ctDifference, outline, partIndexes.flatMap((i) => shaped[i].paths));
    for (const i of partIndexes) {
      if (!holes.length) break;
      const claim = boolean(ClipperLib.ClipType.ctIntersection, offset(shaped[i].paths, SEAM_FILL_PX), holes);
      if (!claim.length) continue;
      shaped[i].paths = boolean(ClipperLib.ClipType.ctUnion, shaped[i].paths, claim);
      holes = boolean(ClipperLib.ClipType.ctDifference, holes, claim);
    }
  }
  // No outline (MZ draft): just a soft shadow under the group, cut here in
  // screen pixels to the outside so it never covers the see-through 동.
  const moved = outline.map((path) => path.map((p) => ({ X: p.X + DROP_PX.dx * SCALE, Y: p.Y - DROP_PX.dy * SCALE })));
  const drop = boolean(ClipperLib.ClipType.ctDifference, moved, outline);
  // A hair over the silhouette and its shadow, so no seam of page colour shows along them.
  const shown = map.alone ? offset(boolean(ClipperLib.ClipType.ctUnion, [...outline, ...moved], []), MASK_SEAM_PX) : undefined;
  return finish(shaped, { tones, outline, drop, shown });
}

/** The mask stays this far (px) off the parts, so their shadow and gaps still show. */
const MASK_PX = 6;
/** How far (px) the mask stays off the silhouette and its shadow. */
const MASK_SEAM_PX = 0.5;
/** Wider than the country: what the mask covers. */
const MASK_WORLD: Ring = [[100, 15], [160, 15], [160, 55], [100, 55], [100, 15]];

const signedArea = (ring: Ring) => ring.reduce((sum, [x, y], i) => {
  const [nx, ny] = ring[(i + 1) % ring.length];
  return sum + x * ny - nx * y;
}, 0);
/** `ring` wound the given way (Kakao reads a polygon's later paths as holes only when they wind against the first). */
const wound = (ring: Ring, ccw: boolean): Ring => ((signedArea(ring) > 0) === ccw ? ring : [...ring].reverse());

/** The world with the shown areas cut out, and the holes in them (other areas' enclaves) filled back in. */
function maskOf(shown: PolygonRings[]): PolygonRings[] {
  return [
    [wound(MASK_WORLD, true), ...shown.map(([outer]) => wound(outer, false))],
    ...shown.flatMap(([, ...holes]) => holes.map((hole) => [wound(hole, true)])),
  ];
}

/** How far the shadow falls, right and down (px; screen up is +Y in the projection). */
export const DROP_PX = { dx: 2, dy: 3 };

/** Holes in the shadow's outline smaller than a square this wide (px) are filled. */
const OUTLINE_HOLE_PX = 30;

/**
 * The tones the split parts are drawn in and the share of the drawn area
 * each aims for: 7:2:1 — a base, a pastel, a little accent (MZ draft; it
 * replaced M11's four-colour map).
 */
export const TONE_SHARES = [0.7, 0.2, 0.1];
export const PART_TONES = TONE_SHARES.length;

/** A small stable hash, so ties between areas break the same way on every screen. */
function hashKey(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

type TonePart = { index: number; key: string; area: number; at?: { X: number; Y: number } };

/**
 * A tone for each part, 7:2:1 by area (`TONE_SHARES`). Going out from
 * `middle` (the screen's centre, where the eye goes), each part takes the
 * pastel or the accent — whichever is further behind its share — unless a
 * neighbour already has it; failing both, the base. So the pastel and the
 * accent gather in one patch round the middle, never touching their own
 * colour, with the base between them; once their shares are used up the
 * rest is base (at 70% it can't help touching itself; the gaps keep those
 * apart). Indexed like `parts`' `index` (other entries left undefined).
 */
export function toneParts(parts: TonePart[], neighbours: Map<number, number[]> = new Map(), middle?: { X: number; Y: number }): number[] {
  const tones: number[] = [];
  const total = parts.reduce((sum, p) => sum + p.area, 0);
  const distance = (p: TonePart) => (middle && p.at ? Math.hypot(p.at.X - middle.X, p.at.Y - middle.Y) : 0);
  const order = [...parts].sort((a, b) => distance(a) - distance(b) || hashKey(a.key) - hashKey(b.key) || a.index - b.index);
  const left = TONE_SHARES.map((share) => share * total);
  for (const part of order) {
    const taken = new Set((neighbours.get(part.index) ?? []).map((j) => tones[j]));
    // Only while most of the part still fits in the share, so the shares aren't overrun.
    const open = [1, 2].filter((t) => !taken.has(t) && left[t] >= part.area / 2);
    const tone = open.sort((a, b) => left[b] / TONE_SHARES[b] - left[a] / TONE_SHARES[a])[0] ?? 0;
    tones[part.index] = tone;
    left[tone] -= part.area;
  }
  return tones;
}

/**
 * A quick stand-in while `renderAreaMap` works: cached shapes where there
 * are any, the rest only inset by the gap with their corners left sharp.
 * Tens of milliseconds where the full shaping can take a second, so a fresh
 * screen isn't left empty meanwhile.
 */
export function renderAreaDraft(map: AreaMap, viewport: MapViewport, cache?: AreaShapeCache): AreaShapes {
  if (!validViewport(viewport)) return { parts: [], others: [] };
  const { offset, visibleOf, cached, shapeAll, finish } = screenTools(map, viewport, cache);
  return finish(shapeAll((area, part) => cached(area, part) ?? (map.seams ? visibleOf(area).paths : offset(visibleOf(area).paths, -GAP_PX, true))));
}

import { AreaShapeCache, areaFocusKey, areaRenderWindow, renderAreaDraft, renderAreaMap, type AreaLabel, type AreaMap, type AreaShapes } from '../domain/adminAreas';
import { placeAreaLabels as placeNames, sameLabels, type LabelCover } from '../domain/areaLabels';

/** District names stay off the map (2026-11-02): no address text over the map. */
export const AREA_NAMES_SHOWN = false;
const placeAreaLabels: typeof placeNames = (...args) => (AREA_NAMES_SHOWN ? placeNames(...args) : []);
import { shapeBaseMap, type BaseShapes } from '../domain/baseShapes';
import type { Bbox, MapViewport } from '../domain/districtMap';
import { StaticAdminAreaService, type AdminAreaService } from './adminAreaService';
import { StaticKoreaMapService, type KoreaMapService } from './koreaMapService';
import type { AreaStage } from '../domain/mapStage';

/** What changed on the map: new shapes (with their labels), or only the labels. */
export type AreaUpdate = { shapes: AreaShapes } | { labels: AreaLabel[] };

/**
 * Shapes are redrawn once the zoom drifts this far (as a power of two) from
 * the one they were drawn for: gaps and corner radii are in screen pixels,
 * and within ±0.25 zoom they stay within about 20% of their size.
 */
const RESCALE_LOG2 = 0.25;
/**
 * A full drawing slower than this (ms) on this device is preceded by a quick
 * draft whenever the screen shows parts nothing was drawn for yet.
 */
const DRAFT_AFTER_MS = 120;

/** The region a drawing covers (wider than the screen), at the screen's pixel scale. */
function drawWindow(viewport: MapViewport): MapViewport {
  const bounds = areaRenderWindow(viewport);
  const widthPx = viewport.widthPx * ((bounds.east - bounds.west) / (viewport.bounds.east - viewport.bounds.west));
  return { bounds, widthPx };
}

/** The land on the main map's 전국 and 시도 steps: every area's own outline; null on the other screens. */
function plainLand(map: AreaMap, stage: AreaStage | undefined): BaseShapes | null {
  if (stage?.level !== 'nation' && stage?.level !== 'sido') return null;
  return { land: [...map.parts, ...map.others].flatMap((area) => area.polygons) };
}

/** Lets a newer screen's message in before the slow part starts. */
const yieldToMessages = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const inside = (inner: Bbox, outer: Bbox) =>
  inner.west >= outer.west && inner.east <= outer.east && inner.south >= outer.south && inner.north <= outer.north;
const degPerPx = (viewport: MapViewport) => (viewport.bounds.east - viewport.bounds.west) / viewport.widthPx;

interface Drawn {
  focusCode: string;
  degPerPx: number;
  window: Bbox;
  shapes: AreaShapes;
  labels: AreaLabel[];
}

/**
 * Turns a screen into area shapes. Rounding the areas is the slow part (tens
 * to hundreds of ms per screen), so a pan that stays inside what the last
 * drawing covered, at about the same zoom and with the same focus, reuses it
 * and only moves the name labels that would leave the screen. Runs in the
 * area worker; on the main thread only where workers aren't available.
 */
export class AreaRenderer {
  private drawn: Drawn | null = null;
  private readonly cache = new AreaShapeCache();
  /**
   * How long the last full drawing took, per level (the focus code's length:
   * 시도, 시군구, 읍면동); unknown, so drafted, until then.
   */
  private drawMs = new Map<number, number>();

  constructor(
    private readonly service: AdminAreaService = new StaticAdminAreaService(),
    private readonly baseMaps: KoreaMapService = new StaticKoreaMapService(),
  ) {}

  /**
   * null: nothing to change (no data, or a newer request took over).
   * `focusRange` picks the area to split; `cover` keeps labels clear of the
   * app's bars and buttons. `onDraft` gets a quick stand-in first when the
   * full drawing is likely to keep part of the screen empty for a while.
   */
  async render(
    viewport: MapViewport,
    at: { cover?: LabelCover; stage?: AreaStage } = {},
    isCurrent: () => boolean = () => true,
    onDraft?: (update: AreaUpdate) => void,
  ): Promise<AreaUpdate | null> {
    // Reuse a complete drawing before starting any new terrain work.
    const window = drawWindow(viewport);
    const map = await this.service.fetchAreaMap(viewport, window.bounds, undefined, at.stage);
    if (!map || !isCurrent()) return null;
    const last = this.drawn;
    if (last && last.focusCode === areaFocusKey(map) && inside(viewport.bounds, last.window) &&
      Math.abs(Math.log2(degPerPx(viewport) / last.degPerPx)) <= RESCALE_LOG2) {
      const labels = placeAreaLabels(last.shapes, viewport, last.labels, at.cover);
      if (sameLabels(labels, last.labels)) return null;
      last.labels = labels;
      return { labels };
    }
    // The main map's 전국 and 시도 steps: the land is the areas themselves
    // (their source outlines, unshaped), there at once. The base map's land
    // for a whole 시도 took seconds to shape, and at that scale it shows
    // nothing the areas don't — only the gaps between them, which this fills too.
    const plain = plainLand(map, at.stage);
    // Only fetch when a new drawing is needed; small pans reuse its terrain.
    // Start loading now, but paint administrative shapes without waiting for it.
    const baseMap = plain ? null : this.baseMaps.fetchBaseMap(window).catch(() => null);
    // Zooming in or a new focus keeps the old shapes up meanwhile; only a
    // screen reaching past them (first load, zooming out, a long pan) shows
    // empty map, and gets the draft.
    // The base map covers the same window the shapes are drawn for, so a pan
    // that reuses the drawing (above) still has water and roads under it.
    // Missing (no tiles, a failed load): the areas are drawn anyway.
    let draftLabels: AreaLabel[] = [];
    // A step on the main map (A, B, C) is a new picture, not a zoom: the old
    // one stretched or shrunk over it reads as broken, so it gets the draft too.
    const stepped = !!at.stage && !!last && last.focusCode !== areaFocusKey(map);
    if (onDraft && (!last || stepped || !inside(viewport.bounds, last.window)) && (this.drawMs.get(map.focus.code.length) ?? Infinity) > DRAFT_AFTER_MS) {
      const draft = renderAreaDraft(map, viewport, this.cache);
      draftLabels = placeAreaLabels(draft, viewport, [], at.cover);
      onDraft(this.update(draft, draftLabels, plain ?? undefined));
      // The map now shows the draft, not the last drawing.
      this.drawn = null;
    }
    await yieldToMessages();
    if (!isCurrent()) return null;
    const full = this.draw(map, viewport, at.cover, draftLabels, plain ?? undefined);
    if (plain) return full;
    // The base map for a whole 시군구 can take seconds: a step shows its
    // areas now, over the terrain already up, and the terrain follows.
    if (at.stage && (stepped || !last) && onDraft) onDraft(full);
    const drawn = this.drawn;
    // A newer screen must not reuse a drawing whose terrain is still pending.
    this.drawn = null;
    const loaded = await baseMap!;
    if (!isCurrent()) return null;
    const base = loaded ? shapeBaseMap(loaded, window) : undefined;
    this.drawn = drawn;
    // An explicit missing base clears old terrain after a failed load. Drafts
    // omit the property so the UI can retain terrain only while loading.
    return 'shapes' in full ? { shapes: { ...full.shapes, base } } : full;
  }

  private draw(map: AreaMap, viewport: MapViewport, cover: LabelCover | undefined, previous: AreaLabel[], base?: BaseShapes): AreaUpdate {
    const started = performance.now();
    const shapes = renderAreaMap(map, viewport, this.cache);
    this.drawMs.set(map.focus.code.length, performance.now() - started);
    // Names stay where the draft put them if they still fit.
    const labels = placeAreaLabels(shapes, viewport, previous, cover);
    this.drawn = { focusCode: areaFocusKey(map), degPerPx: degPerPx(viewport), window: areaRenderWindow(viewport), shapes, labels };
    return this.update(shapes, labels, base);
  }

  private update(shapes: AreaShapes, labels: AreaLabel[], base?: BaseShapes): AreaUpdate {
    // The tags only serve label placement, which stays here.
    const { partTags: _p, otherTags: _o, ...drawnShapes } = shapes;
    return { shapes: { ...drawnShapes, labels, ...(base ? { base } : {}) } };
  }
}

import maplibregl, { type Map as MapLibreMap, type Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { AreaLabel, AreaShapes } from '../domain/adminAreas';
import { layOutStageMarks, type StageMarkView } from './stageLayout';
import { stageGrow, type StageMark } from '../domain/stageMarks';
import { metersPerPixel } from '../domain/districtMap';
import type { PlaceRef } from '../types/course';
import { colourToken, resolvedColour } from '../lib/cssColour';
import { onAppVisibility } from '../lib/native';
import {
  attachLongPress,
  createAreaLabelElement,
  createMarkerElement,
  createMyLocationElement,
  createPinElement,
  createNearbyPlaceElement,
  syncNearbyPlaces,
  createStageMarkElement,
  syncAreaLabels,
  type CourseMap,
  type CourseMapOptions,
  type MapPadding,
  type PinMarker,
  ADMIN_ATTRIBUTION,
  createGroupPingElement,
  type GroupPingMark,
} from './courseMap';
import { AREA_SOURCES, BASE_SOURCES, MAP_LAYERS, SHADOW, WATER_TOKEN, mapSourceData, type MapLayerId, type MapLayerSpec } from './mapStyle';

/** A fading fill's opacity while shown (the tones carry their own alpha). */
const fillOpacity = (id: MapLayerId) => (id === 'area-shadow' ? SHADOW.opacity : 1);

/** A route's glide into view (App waits for its end before playing the route in). */
const GLIDE_MS = 1000;
const FOCUS_MS = 500;

/** Slow at both ends, with no sudden push in the middle. */
function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

const GUIDE_SOURCE = 'guide-line';
/**
 * A layer's colour as MapLibre takes it: one token, or for the 동 tint a
 * `match` on each feature's tone (neighbours differ, M11).
 */
function layerColour(layer: MapLayerSpec): string | maplibregl.ExpressionSpecification {
  if (!layer.tones) return colourToken(layer.token, layer.fallback);
  const byTone = layer.tones.flatMap((token, tone) => [tone, colourToken(token, layer.fallback)]);
  return ['match', ['get', 'tone'], ...byTone, colourToken(layer.token, layer.fallback)] as unknown as maplibregl.ExpressionSpecification;
}

/** Matches the area names' fade (.map-area-label transition). */
const TINT_FADE_MS = 250;
const FOCUS_ZOOM = 15;
/** The main map's tilt when it opens, in degrees (MapLibre only; Kakao maps are flat). */
const MAP_PITCH = 40;

export class MapLibreCourseMap implements CourseMap {
  readonly provider = 'maplibre' as const;
  private readonly map: MapLibreMap;
  private stops: PlaceRef[] = [];
  private stopMarkers: Marker[] = [];
  private meMarker: Marker | null = null;
  private pinMarkers: Marker[] = [];
  private nearbyMarkers = new Map<string, Marker>();
  private stageMarks: Marker[] = [];
  private stageViews: StageMarkView[] = [];
  private stageScale = 1;
  /** 내 위치, which the stickers leave in sight. */
  private mePlace: [number, number] | null = null;
  private stageMpp: number | null = null;
  private stageGrowMax: number | undefined;
  private groupMarkers: Marker[] = [];
  private guide: [number, number][] = [];
  private areas: AreaShapes | null = null;
  private areaLabels = new Map<string, { label: AreaLabel; marker: Marker }>();
  private readonly detachLongPress: () => void;
  private readonly sizeWatch: ResizeObserver | null;
  private readonly detachVisibility: () => void;
  private removed = false;
  /** Set once the style has loaded: the map renders from then on. */
  private ready = false;
  private tintShown = true;

  constructor(container: HTMLElement, private readonly options: CourseMapOptions) {
    this.map = new maplibregl.Map({
      container,
      style: {
        version: 8, sources: {},
        layers: [{ id: 'background', type: 'background', paint: {
          'background-color': colourToken(WATER_TOKEN.token, WATER_TOKEN.fallback),
        } }],
      },
      center: options.center,
      zoom: 12,
      // Opens seen from a slight angle, as TODAY's and the groups' little maps
      // are (2026-12-11); the user can still tilt and turn it by hand.
      pitch: MAP_PITCH,
      attributionControl: false,
    });
    // MapLibre's own size watch skips the first report it gets, taking it for
    // the size it started at. On an iPhone opening the app, the web view can
    // still be settling when the map is made: the size that settles is that
    // first report, so the canvas stayed a strip at the top (the rest bare
    // --surface-2 that a finger can't drag, since the gestures live on the
    // canvas), on the group's map too. Check the canvas against its container
    // on every change, from the start, and again whenever the app comes back.
    this.sizeWatch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.fitCanvas()) : null;
    this.sizeWatch?.observe(container);
    requestAnimationFrame(() => this.fitCanvas());
    this.map.on('load', () => this.fitCanvas());
    this.detachVisibility = onAppVisibility((active) => {
      if (!active) return;
      this.reviveContext();
      this.fitCanvas();
    });
    this.detachLongPress = attachLongPress(container, (x, y) => {
      const at = this.map.unproject([x, y]);
      options.onLongPress?.([at.lng, at.lat]);
    });
    const emitViewport = () => {
      const b = this.map.getBounds();
      // Turned, the bounds are the box around the rotated screen; report the
      // pixel width of that box so meters per pixel (and with it the area
      // gaps, sized in pixels) stay true.
      // Tilted (MAP_PITCH), the far side spans more than the near: report the
      // width the bounds would have at the scale in the middle of the screen,
      // so meters per pixel (and the area gaps, sized in pixels) hold there.
      const widthPx = (b.getEast() - b.getWest()) / (360 / (512 * 2 ** this.map.getZoom()));
      options.onViewportChange?.({
        bounds: { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() },
        widthPx,
        worldDegreesPerPixel: 360 / (512 * 2 ** this.map.getZoom()),
        screen: { width: container.clientWidth, height: container.clientHeight, bearing: this.map.getBearing() },
      });
    };
    this.map.on('load', emitViewport);
    this.map.on('load', () => {
      this.ready = true;
    });
    this.map.on('moveend', emitViewport);
    this.map.on('zoom', () => this.growStageMarks());
    this.map.on('moveend', () => this.spaceStageMarks());
    this.map.on('move', () => {
      if (!options.onMove) return;
      const c = this.map.getCenter();
      options.onMove([c.lng, c.lat]);
    });
    this.map.on('load', () => {
      const token = colourToken;
      // The map's own layers (water, land, the shadow and the 동 tint —
      // mapStyle.ts), added first so the guide/course lines draw above them.
      for (const layer of MAP_LAYERS) {
        if (!this.map.getSource(layer.source)) {
          this.map.addSource(layer.source, {
            type: 'geojson', data: mapSourceData(layer.source, this.areas),
            ...(layer.source === 'area-parts' ? { attribution: ADMIN_ATTRIBUTION } : {}),
          });
        }
        // The shadow and the tint fade with the area names when a route is shown.
        const fade = { duration: TINT_FADE_MS };
        const fades = layer.id === 'area-parts' || layer.id === 'area-shadow';
        if (layer.type === 'line') this.map.addLayer({
          id: layer.id, type: 'line', source: layer.source,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': layerColour(layer), 'line-width': ['get', 'width'],
            // The seams go with the tint they divide.
            ...(layer.id === 'area-seams' ? { 'line-opacity': this.tintShown ? 1 : 0, 'line-opacity-transition': fade } : {}),
          },
        });
        else this.map.addLayer({
          id: layer.id, type: 'fill', source: layer.source,
          paint: {
            'fill-color': layerColour(layer),
            ...(fades ? { 'fill-opacity': this.tintShown ? fillOpacity(layer.id) : 0, 'fill-opacity-transition': fade } : {}),
          },
        });
      }
      this.map.addSource(GUIDE_SOURCE, { type: 'geojson', data: this.guideData() });
      this.map.addLayer({
        id: GUIDE_SOURCE,
        type: 'line',
        source: GUIDE_SOURCE,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': token('--muted', '#8a93a8'), 'line-width': 3, 'line-opacity': 0.8, 'line-dasharray': [0.5, 2] },
      });
    });
  }

  refreshColors(): void {
    if (!this.ready) return; // the layers take the tokens when they're added
    const token = resolvedColour;
    const paint = (id: string, prop: 'fill-color' | 'line-color', name: string) => {
      const color = token(name);
      if (color && this.map.getLayer(id)) this.map.setPaintProperty(id, prop, color);
    };
    const water = token(WATER_TOKEN.token);
    if (water) this.map.setPaintProperty('background', 'background-color', water);
    for (const layer of MAP_LAYERS) {
      if (this.map.getLayer(layer.id)) this.map.setPaintProperty(layer.id, layer.type === 'line' ? 'line-color' : 'fill-color', layerColour(layer));
    }
    paint(GUIDE_SOURCE, 'line-color', '--muted');
  }

  private guideData(): GeoJSON.Feature<GeoJSON.LineString> {
    return {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: this.guide.length >= 2 ? this.guide : [] },
    };
  }

  setAreaTint(shown: boolean): void {
    if (shown === this.tintShown) return;
    this.tintShown = shown;
    if (!this.ready) return;
    for (const id of ['area-parts', 'area-shadow'] as const) {
      if (this.map.getLayer(id)) this.map.setPaintProperty(id, 'fill-opacity', shown ? fillOpacity(id) : 0);
    }
    if (this.map.getLayer('area-seams')) this.map.setPaintProperty('area-seams', 'line-opacity', shown ? 1 : 0);
  }

  setAreaMap(shapes: AreaShapes | null): void {
    const before = this.areas;
    this.areas = shapes;
    // A labels-only update keeps the same arrays: no re-upload.
    const areasChanged = !before || !shapes || before.parts !== shapes.parts || before.others !== shapes.others;
    const baseChanged = before?.base !== shapes?.base;
    const sources = new Set([...(areasChanged ? AREA_SOURCES : []), ...(baseChanged ? BASE_SOURCES : [])]);
    for (const id of sources) {
      (this.map.getSource(id) as maplibregl.GeoJSONSource | undefined)?.setData(mapSourceData(id, shapes));
    }
    // New data with the map standing still was sometimes left unpainted until
    // the next move (docs/plan-mainmap-style.md M0): ask for a frame.
    if (sources.size && this.ready) this.map.triggerRepaint();
    syncAreaLabels(this.areaLabels, shapes?.labels ?? [], {
      create: (label) => {
        const marker = new maplibregl.Marker({ element: createAreaLabelElement(label) }).setLngLat(label.at).addTo(this.map);
        // Markers stack in DOM order: right above the canvas keeps the names
        // under every pin and stop added before or after them.
        this.map.getCanvas().after(marker.getElement());
        return marker;
      },
      move: (marker, label) => marker.setLngLat(label.at),
      remove: (marker) => marker.remove(),
    });
  }

  setStageMarks(marks: StageMark[], onSpot?: (mark: StageMark) => void, sizedAtMpp?: number, growMax?: number): void {
    this.stageMpp = sizedAtMpp ?? null;
    this.stageGrowMax = growMax;
    this.growStageMarks();
    this.stageMarks.forEach((m) => m.remove());
    this.stageViews = marks.map((mark) => ({ mark, el: createStageMarkElement(mark, onSpot) }));
    this.spaceStageMarks();
    this.stageMarks = this.stageViews.map(({ mark, el }) =>
      new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(mark.center).addTo(this.map));
  }

  /** The stickers step off one another, once the map is still. */
  private spaceStageMarks(): void {
    if (this.stageViews.length) layOutStageMarks(this.stageViews, this.stageScale, (center) => this.map.project(center), this.mePlace);
  }

  /** B's stickers keep their size on the land: scaled by how far the map zoomed from where they were laid out. */
  private growStageMarks(): void {
    const box = this.map.getContainer();
    if (!this.stageMpp) {
      this.stageScale = 1;
      box.style.removeProperty('--stage-grow');
      return;
    }
    const b = this.map.getBounds();
    // At the middle of the screen, as the viewport reports it (the map is tilted).
    const widthPx = (b.getEast() - b.getWest()) / (360 / (512 * 2 ** this.map.getZoom()));
    const mpp = metersPerPixel({ bounds: { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }, widthPx });
    this.stageScale = stageGrow(this.stageMpp, mpp, this.stageGrowMax);
    box.style.setProperty('--stage-grow', String(this.stageScale));
  }

  setNearbyPlaces(places: PlaceRef[]): void {
    syncNearbyPlaces(this.nearbyMarkers, places, {
      create: (place) => {
        const marker = new maplibregl.Marker({ element: createNearbyPlaceElement(place, this.options.onNearbyPlaceClick) })
          .setLngLat(place.center).addTo(this.map);
        this.map.getCanvas().after(marker.getElement());
        return marker;
      },
      remove: (marker) => marker.remove(),
    });
  }

  setPins(pins: PinMarker[]): void {
    this.pinMarkers.forEach((m) => m.remove());
    this.pinMarkers = pins.map((pin) =>
      new maplibregl.Marker({ element: createPinElement(pin, this.options.onPinClick) }).setLngLat(pin.center).addTo(this.map),
    );
  }

  setGroupPings(marks: GroupPingMark[]): void {
    this.groupMarkers.forEach((m) => m.remove());
    this.groupMarkers = marks.map((mark) =>
      new maplibregl.Marker({ element: createGroupPingElement(mark) }).setLngLat(mark.center).addTo(this.map),
    );
  }

  setGuideLine(points: [number, number][] | null): void {
    this.guide = points ?? [];
    const source = this.map.getSource(GUIDE_SOURCE) as maplibregl.GeoJSONSource | undefined;
    source?.setData(this.guideData());
  }

  fitPoints(points: [number, number][], padding: MapPadding, glideMs = GLIDE_MS): Promise<void> {
    if (points.length === 0) return Promise.resolve();
    this.releaseAnchor();
    if (points.length === 1) {
      this.focus(points[0], padding, glideMs === GLIDE_MS ? FOCUS_MS : glideMs);
      return this.moveSettled();
    }
    const bounds = new maplibregl.LngLatBounds();
    points.forEach((p) => bounds.extend(p));
    // Slow enough to read as a glide, gently eased in and out. A plain ease, not the default fly's
    // zoom-out-and-back arc, which on a short hop reads as a lurch.
    this.map.fitBounds(bounds, { padding, maxZoom: 17, linear: true, easing: easeInOutSine, duration: this.duration(glideMs) });
    return this.moveSettled();
  }

  /**
   * The actual end of the move just started (a jump is already over).
   * Listened for after starting it: starting a move ends the one before,
   * whose moveend must not count. Already settled moves resolve immediately;
   * animated ones wait for moveend, including the eased tail of the glide.
   */
  private moveSettled(): Promise<void> {
    if (!this.map.isMoving()) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        this.map.off('moveend', done);
        resolve();
      };
      this.map.on('moveend', done);
    });
  }

  // Only the numbered stops: the lines between them are StopLines' (drawn in
  // as the stops land), so the map draws none of its own ahead of them.
  setCourse(stops: PlaceRef[]): void {
    this.stops = stops;
    this.stopMarkers.forEach((m) => m.remove());
    this.stopMarkers = stops.map((stop, index) =>
      new maplibregl.Marker({
        element: createMarkerElement(String(index + 1), 'stop', () => this.options.onStopClick?.(index)),
      })
        .setLngLat(stop.center)
        .addTo(this.map),
    );
  }

  setMyLocation(center: [number, number] | null): void {
    const came = !this.mePlace !== !center;
    this.mePlace = center;
    // Only as it comes or goes: following every step would keep the stickers shuffling.
    if (came) this.spaceStageMarks();
    if (!center) {
      this.meMarker?.remove();
      this.meMarker = null;
      return;
    }
    // Moved, not rebuilt: the position updates every few seconds.
    if (this.meMarker) this.meMarker.setLngLat(center);
    else this.meMarker = new maplibregl.Marker({ element: createMyLocationElement() }).setLngLat(center).addTo(this.map);
  }

  fitCourse(padding: MapPadding, glideMs?: number): Promise<void> {
    return this.fitPoints(
      this.stops.map((s) => s.center),
      padding,
      glideMs,
    );
  }

  focus(center: [number, number], padding?: MapPadding, glideMs = FOCUS_MS): void {
    this.releaseAnchor();
    // `offset`, not `padding`: easeTo's padding sticks to the map and would
    // be added to the next fitBounds padding, making the course unfittable.
    const offset: [number, number] = padding
      ? [(padding.left - padding.right) / 2, (padding.top - padding.bottom) / 2]
      : [0, 0];
    this.map.easeTo({ center, zoom: Math.max(this.map.getZoom(), FOCUS_ZOOM), offset, duration: this.duration(glideMs) });
  }

  /**
   * Animated moves only run while the map renders, and it doesn't until its
   * style has loaded (a slow or blocked basemap): an ease then never gets
   * anywhere. Until then, moves jump straight there. (Not isStyleLoaded():
   * that is also false for a moment after any source's setData, as when a
   * route's stops are put on the map just before gliding to them.)
   */
  private duration(ms: number): number {
    return this.ready ? ms : 0;
  }

  setPanEnabled(enabled: boolean): void {
    if (enabled) this.map.dragPan.enable();
    else this.map.dragPan.disable();
  }

  setZoomEnabled(enabled: boolean): void {
    const handlers = [this.map.scrollZoom, this.map.touchZoomRotate, this.map.doubleClickZoom, this.map.boxZoom, this.map.keyboard];
    for (const handler of handlers) {
      if (enabled) handler.enable();
      else handler.disable();
    }
    if (enabled) this.setAnchored(this.anchored);
  }

  holdZoomOut(outBy: number | null): void {
    this.map.setMinZoom(outBy == null ? null : this.map.getZoom() - Math.log2(Math.max(outBy, 1)));
  }

  lonLatAt(clientX: number, clientY: number): [number, number] | null {
    const rect = this.map.getContainer().getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const at = this.map.unproject([clientX - rect.left, clientY - rect.top]);
    return [at.lng, at.lat];
  }

  centerOn(center: [number, number], dropPx = 0): void {
    if (dropPx <= 0) {
      this.releaseAnchor();
      this.map.easeTo({ center, offset: [0, dropPx], duration: this.duration(400) });
      return;
    }
    // A card stands over the place: padding (not an offset) makes the place
    // the map's centre, and the user's zooming goes around it until the card
    // closes (releaseAnchor), so the card's tail stays on the place.
    this.map.easeTo({ center, padding: { top: 2 * dropPx, right: 0, bottom: 0, left: 0 }, duration: this.duration(400) });
    this.setAnchored(true);
  }

  releaseAnchor(): void {
    if (!this.anchored) return;
    this.setAnchored(false);
    // Drop the padding without moving the picture: the screen's middle becomes the centre again.
    const box = this.map.getContainer();
    const middle = this.map.unproject([box.clientWidth / 2, box.clientHeight / 2]);
    this.map.jumpTo({ center: middle, padding: { top: 0, right: 0, bottom: 0, left: 0 } });
  }

  private anchored = false;

  /** Pinches and the wheel zoom around the map's centre (the anchored place) or under the fingers. */
  private setAnchored(on: boolean): void {
    this.anchored = on;
    const options = on ? { around: 'center' as const } : undefined;
    // enable() ignores its options while already on: off and on again.
    for (const handler of [this.map.scrollZoom, this.map.touchZoomRotate]) {
      if (!handler.isEnabled()) continue;
      handler.disable();
      handler.enable(options);
    }
  }

  getCenter(): [number, number] {
    const c = this.map.getCenter();
    return [c.lng, c.lat];
  }

  resize(): void {
    this.map.resize();
  }

  /** The canvas (and with it where gestures land) the size of its container. */
  private fitCanvas(): void {
    if (this.removed) return;
    const container = this.map.getContainer();
    const canvas = this.map.getCanvas();
    if (!container.isConnected || container.clientWidth === 0 || container.clientHeight === 0) return;
    if (Math.abs(canvas.clientWidth - container.clientWidth) > 1 || Math.abs(canvas.clientHeight - container.clientHeight) > 1) {
      this.map.resize();
      this.map.triggerRepaint();
    }
  }

  /**
   * iOS can take the WebGL context away while the app is in the background
   * and not hand it back: the map goes blank. MapLibre restores itself on
   * `webglcontextrestored`, so ask for that when the app returns.
   */
  private reviveContext(): void {
    const gl = this.map.painter?.context?.gl as WebGLRenderingContext | undefined;
    if (!gl?.isContextLost()) return;
    try {
      gl.getExtension('WEBGL_lose_context')?.restoreContext();
    } catch {
      // Nothing more to do: it comes back on its own or not at all.
    }
  }

  destroy(): void {
    this.removed = true;
    this.sizeWatch?.disconnect();
    this.detachVisibility();
    this.detachLongPress();
    this.setNearbyPlaces([]);
    this.map.remove();
  }
}

import type { CourseMap } from './courseMap';

/** What the main map's step (domain/mapStage.ts) holds back from the user. */
export interface StageLock {
  /** The map doesn't move under a finger. */
  pan: boolean;
  /** No pinch, wheel or double-tap zoom. */
  zoom: boolean;
  /** A and B: a place the app moves to (a pin's card) is shown close up, which puts the map in C. */
  place: boolean;
}

export type StagedCourseMap = CourseMap & {
  setStageLock(lock: StageLock): void;
  /** How many times the app has moved the map itself (a step, a search, a pin, a route): moves since are the user's. */
  appMoves(): number;
  /**
   * The place the app's last move was to (a pin's or a ping's card, which
   * glides it off the screen's middle), or null after a fit: the step goes by it.
   */
  appTarget(): [number, number] | null;
};

/**
 * The map as the app uses it, with the step's locks laid over it: dragging
 * stays off while either a route stroke or the step wants it off, and
 * `centerOn` (which keeps the zoom) zooms in when the map is out at A or B,
 * where keeping the zoom would leave a pin's card over the whole country.
 */
export function withStageLock(map: CourseMap): StagedCourseMap {
  let routePan = true;
  let lock: StageLock = { pan: false, zoom: false, place: false };
  let moves = 0;
  let target: [number, number] | null = null;
  const applyPan = () => map.setPanEnabled(routePan && !lock.pan);
  const overrides: Partial<StagedCourseMap> = {
    setPanEnabled(enabled: boolean) {
      routePan = enabled;
      applyPan();
    },
    setStageLock(next: StageLock) {
      lock = next;
      applyPan();
      map.setZoomEnabled(!next.zoom);
    },
    appMoves: () => moves,
    appTarget: () => target,
    // The app's own moves (a step, a route, a search) may go out past a step's fit.
    fitCourse(padding, glideMs) {
      moves++;
      target = null;
      map.holdZoomOut(null);
      return map.fitCourse(padding, glideMs);
    },
    fitPoints(points, padding, glideMs) {
      moves++;
      target = null;
      map.holdZoomOut(null);
      return map.fitPoints(points, padding, glideMs);
    },
    focus(center, padding) {
      moves++;
      target = center;
      map.holdZoomOut(null);
      map.focus(center, padding);
    },
    centerOn(center: [number, number], dropPx = 0) {
      moves++;
      target = center;
      // focus() offsets by half the padding difference: twice the drop on top sets it that far below the middle.
      if (lock.place) map.holdZoomOut(null);
      if (lock.place) map.focus(center, { top: 2 * dropPx, right: 0, bottom: 0, left: 0 });
      else map.centerOn(center, dropPx);
    },
  };
  return new Proxy(map, {
    get(target, prop) {
      if (prop in overrides) return overrides[prop as keyof StagedCourseMap];
      // Bound to the map itself: its methods keep their own state.
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as StagedCourseMap;
}

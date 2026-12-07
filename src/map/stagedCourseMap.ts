import type { CourseMap } from './courseMap';

/** What the main map's step (domain/mapStage.ts) holds back from the user. */
export interface StageLock {
  /** A: the map doesn't move under a finger. */
  pan: boolean;
  /** A and B: no pinch, wheel or double-tap zoom (those step between A, B and C instead). */
  zoom: boolean;
  /** A and B: a place the app moves to (a pin's card) is shown close up, which puts the map in C. */
  place: boolean;
}

export type StagedCourseMap = CourseMap & { setStageLock(lock: StageLock): void };

/**
 * The map as the app uses it, with the step's locks laid over it: dragging
 * stays off while either a route stroke or the step wants it off, and
 * `centerOn` (which keeps the zoom) zooms in when the map is out at A or B,
 * where keeping the zoom would leave a pin's card over the whole country.
 */
export function withStageLock(map: CourseMap): StagedCourseMap {
  let routePan = true;
  let lock: StageLock = { pan: false, zoom: false, place: false };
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
    centerOn(center: [number, number], dropPx = 0) {
      // focus() offsets by half the padding difference: twice the drop on top sets it that far below the middle.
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

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { metersPerPixel, type Bbox, type LonLat, type MapViewport } from '../domain/districtMap';
import {
  NATION_BBOX, areaStageOf, fitBboxOf, fitMpp, fitViewport, settleAction, stageTitle, viewportCenter, zoomStep,
  type AreaStage, type MapStage,
} from '../domain/mapStage';
import { StaticAdminAreaService } from '../services/adminAreaService';
import { areaContains, bboxCenter, type AdminArea } from '../domain/adminAreas';
import type { MapPadding } from '../map/courseMap';
import type { StageLock, StagedCourseMap } from '../map/stagedCourseMap';

/** How long a step's glide takes: quick, it's a tap's answer. */
const STEP_GLIDE_MS = 450;
/**
 * How long after a step's move has ended its own settling reports are still
 * its own (Kakao reports idle a moment after it jumps). The areas are already
 * drawn by then (for the landing spot), so this costs nothing on screen.
 */
const STEP_SETTLE_MS = 150;
/** A two-finger spread past this ratio (or a pinch under its inverse) is one step in (or out). */
const PINCH_STEP = 1.2;
/** Wheel travel (px) that makes one step; then a pause before the next. */
const WHEEL_STEP = 60;
const WHEEL_REST_MS = 500;
/** A tap on A or B: no further than this from where it went down, and quicker than a long press. */
const TAP_SLOP_PX = 10;
const TAP_MS = 450;
/** Room the step's name takes under the search bar, on top of the usual padding. */
const TITLE_ROOM_PX = 50;

let areas: StaticAdminAreaService | null = null;
/** The area files on the main thread (the worker has its own copy for drawing). */
export const areaService = () => (areas ??= new StaticAdminAreaService());

const corners = (b: Bbox): [number, number][] => [[b.west, b.south], [b.east, b.north]];

interface Options {
  map: StagedCourseMap | null;
  viewport: MapViewport | null;
  mapEl: RefObject<HTMLElement | null>;
  padding: () => MapPadding;
  /** The pin screen's map is what's in front (not a page, not a group). */
  active: boolean;
  /**
   * A tap on C or D may step (on C's land into D, on the blank space around
   * either back a step): not while a tap there means something else
   * (closing a card, a route, the pin list).
   */
  taps: boolean;
}

/**
 * The main map's steps (domain/mapStage.ts): A every 시도, B one 시도, C a
 * 시군구 and closer, D one of its 읍면동. Taps and pinches on A and B step
 * between them, a tap on C's land goes into D, a tap on the blank space
 * around B, C or D steps back, C or D zoomed out past where it was fitted
 * goes back a step, and a move the app
 * makes to a place (a search, a pin, a route) lands in C.
 */
export function useMapStage({ map, viewport, mapEl, padding, active, taps }: Options): {
  stage: MapStage;
  areaStage: AreaStage;
  /** The screen to draw the areas for: where a step will land while it glides, else null (the map's own). */
  areaViewport: MapViewport | null;
  title: string;
} {
  const [stage, setStageState] = useState<MapStage>({ level: 'sgg', code: null, name: '', bbox: null, floorMpp: null });
  // What the area worker splits: set as a step's move ends, so the old split stays up while it glides.
  const [areaStage, setAreaStage] = useState<AreaStage>({ level: 'sgg' });
  // Where a step's glide will land, while it glides: what the areas are drawn for meanwhile.
  const [landing, setLanding] = useState<MapViewport | null>(null);
  const stageRef = useRef(stage);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const latest = useRef({ map, padding, active, taps });
  latest.current = { map, padding, active, taps };
  // The area B, C or D shows, for telling a tap on it from one on the blank space around it.
  const focusArea = useRef<AdminArea | null>(null);
  // A step the app is making: its own moves aren't the user's.
  const stepping = useRef(0);
  const busy = useRef(false);
  // Where the last step left the map, for telling a drag or a dive from it.
  const fitted = useRef<{ center: LonLat; mpp: number } | null>(null);
  // Area lookups answer late: only the newest counts.
  const lookup = useRef(0);

  const setStage = useCallback((next: MapStage) => {
    stageRef.current = next;
    setStageState(next);
  }, []);

  const fitBox = useCallback(() => {
    const rect = mapEl.current?.getBoundingClientRect();
    const pad = latest.current.padding();
    return { width: rect?.width ?? 375, height: rect?.height ?? 812, padding: { ...pad, top: pad.top + TITLE_ROOM_PX } };
  }, [mapEl]);

  /** Moves to `bbox` as `next`; resolves with the map's scale once it's there (null if a newer step took over). */
  const step = useCallback(async (next: MapStage, bbox: Bbox): Promise<number | null> => {
    const current = latest.current.map;
    if (!current) return null;
    const id = ++stepping.current;
    busy.current = true;
    setStage(next);
    current.setStageLock(stageLockOf(next));
    // The areas are drawn for where the map will land while it glides there
    // (not for each frame of the glide, which only kept the worker busy).
    const box = fitBox();
    setAreaStage(areaStageOf(next));
    setLanding(fitViewport(bbox, box));
    await current.fitPoints(corners(bbox), box.padding, STEP_GLIDE_MS);
    if (id !== stepping.current) return null;
    await new Promise((resolve) => setTimeout(resolve, STEP_SETTLE_MS));
    if (id !== stepping.current) return null;
    busy.current = false;
    setLanding(null);
    const view = viewportRef.current;
    const mpp = view ? metersPerPixel(view) : NaN;
    fitted.current = view ? { center: viewportCenter(view), mpp } : null;
    return mpp;
  }, [fitBox, setStage]);

  const toNation = useCallback(() => {
    void step({ level: 'nation' }, NATION_BBOX);
  }, [step]);

  /**
   * B for the 시도 under `at`, or — out of a 시군구 — that 시군구's own 시도
   * (its code starts with the 시도's), wherever the map was zoomed out.
   */
  const toSido = useCallback(async (at: LonLat, fromSgg?: string) => {
    const ask = ++lookup.current;
    const sido = fromSgg
      ? (await areaService().sidoList()).find((a) => fromSgg.startsWith(a.code)) ?? await areaService().sidoAt(at)
      : await areaService().sidoAt(at);
    if (!sido || ask !== lookup.current) return;
    focusArea.current = sido;
    const bbox = fitBboxOf(sido);
    void step({ level: 'sido', code: sido.code, name: sido.name, bbox }, bbox);
  }, [step]);

  const toSgg = useCallback(async (at: LonLat) => {
    const ask = ++lookup.current;
    const sgg = await areaService().sggAt(at);
    if (!sgg || ask !== lookup.current) return;
    focusArea.current = sgg;
    const bbox = fitBboxOf(sgg);
    const next: MapStage = { level: 'sgg', code: sgg.code, name: sgg.name, bbox, floorMpp: null };
    const mpp = await step(next, bbox);
    // C's floor is where clicking into it left the map.
    if (mpp && stageRef.current === next) setStage({ ...next, floorMpp: mpp });
  }, [setStage, step]);

  /** D: the 읍면동 of C's 시군구 under `at`. */
  const toDong = useCallback(async (at: LonLat) => {
    const was = stageRef.current;
    if (was.level !== 'sgg' || !was.code || !was.bbox) return;
    const ask = ++lookup.current;
    const dong = await areaService().dongAt(was.code, at);
    if (!dong || ask !== lookup.current || stageRef.current !== was) return;
    focusArea.current = dong;
    const bbox = fitBboxOf(dong);
    const next: MapStage = { level: 'dong', code: dong.code, name: dong.name, bbox, floorMpp: null,
      sgg: { code: was.code, name: was.name, bbox: was.bbox } };
    const mpp = await step(next, bbox);
    // (Read afresh: another step may have taken over meanwhile.)
    const now = stageRef.current as MapStage;
    if (mpp && now === next) setStage({ ...next, floorMpp: mpp });
  }, [setStage, step]);

  /** Back from D to its 시군구, fitted again. */
  const outToSgg = useCallback(async () => {
    const was = stageRef.current;
    if (was.level !== 'dong') return;
    const ask = ++lookup.current;
    const sgg = await areaService().sggAt(bboxCenter(was.sgg.bbox));
    if (ask !== lookup.current) return;
    focusArea.current = sgg?.code === was.sgg.code ? sgg : null;
    const next: MapStage = { level: 'sgg', code: was.sgg.code, name: was.sgg.name, bbox: was.sgg.bbox, floorMpp: null };
    const mpp = await step(next, was.sgg.bbox);
    const now = stageRef.current as MapStage;
    if (mpp && now === next) setStage({ ...next, floorMpp: mpp });
  }, [setStage, step]);

  /** B under the 시도 now in the middle, without moving (dragged there). */
  const holdSido = useCallback(async (at: LonLat) => {
    const ask = ++lookup.current;
    const sido = await areaService().sidoAt(at);
    const was = stageRef.current;
    if (!sido || ask !== lookup.current || was.level !== 'sido' || was.code === sido.code) return;
    const next: MapStage = { level: 'sido', code: sido.code, name: sido.name, bbox: fitBboxOf(sido) };
    focusArea.current = sido;
    setStage(next);
    setAreaStage(areaStageOf(next));
  }, [setStage]);

  /** C without moving (the app took the map to a place, or it was panned on to the next 시군구). */
  const holdSgg = useCallback(async (at: LonLat, mpp: number) => {
    const ask = ++lookup.current;
    const sgg = await areaService().sggAt(at);
    if (!sgg || ask !== lookup.current) return;
    const was = stageRef.current;
    if (was.level === 'sgg' && was.code === sgg.code) return;
    focusArea.current = sgg;
    const bbox = fitBboxOf(sgg);
    const floor = Math.max(fitMpp(bbox, fitBox()), mpp);
    fitted.current = null;
    const next: MapStage = { level: 'sgg', code: sgg.code, name: sgg.name, bbox, floorMpp: floor };
    setStage(next);
    setAreaStage({ level: 'sgg', code: sgg.code });
    latest.current.map?.setStageLock(stageLockOf(next));
  }, [fitBox, setStage]);

  // The map at rest after the user (or the app, outside a step) moved it.
  const restMpp = useRef<number | null>(null);
  useEffect(() => {
    if (!viewport || !active || busy.current || !map) return;
    const action = settleAction(stageRef.current, viewport, fitted.current);
    const mpp = metersPerPixel(viewport);
    const before = restMpp.current;
    restMpp.current = mpp;
    // Zooming out of C only ever leads back to its own 시도: a zoom-out that
    // rests over another 시군구 doesn't take the map there on the way.
    if (action.kind === 'refocusSgg' && before && mpp > before * 1.02) return;
    if (action.kind === 'toSido') {
      const now = stageRef.current;
      void toSido(action.at, now.level === 'sgg' ? now.code ?? undefined : undefined);
    }
    else if (action.kind === 'refocusSido') void holdSido(action.at);
    else if (action.kind === 'toSgg' || action.kind === 'refocusSgg') void holdSgg(action.at, mpp);
    else if (action.kind === 'outToSgg') void outToSgg();
  }, [viewport, active, map, toSido, holdSido, holdSgg, outToSgg]);

  // Pinches, wheels and taps on the map: steps on A, B and C (D zooms itself, and goes out past its floor).
  useEffect(() => {
    const el = mapEl.current;
    if (!el || !active || !map) return;
    const onStep = (direction: 'in' | 'out', clientX: number, clientY: number) => {
      if (busy.current) return;
      const now = stageRef.current;
      if (now.level === 'dong') return;
      const to = zoomStep(now, direction);
      if (to === 'toNation') return toNation();
      // Out of C: its own 시도, wherever the fingers were.
      if (to === 'toSido' && now.level === 'sgg') {
        return void (now.bbox && toSido(bboxCenter(now.bbox), now.code ?? undefined));
      }
      const at = map.lonLatAt(clientX, clientY);
      if (!at) return;
      if (to === 'toSido') void toSido(at);
      else if (to === 'toSgg') void toSgg(at);
      else if (to === 'toDong') void toDong(at);
    };

    let pinch: { distance: number; x: number; y: number; done: boolean } | null = null;
    const spread = (touches: TouchList) =>
      Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    const touchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return void (pinch = null);
      pinch = {
        distance: spread(e.touches), done: false,
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      };
    };
    const touchMove = (e: TouchEvent) => {
      if (!pinch || pinch.done || e.touches.length !== 2) return;
      const ratio = spread(e.touches) / Math.max(pinch.distance, 1);
      if (ratio > PINCH_STEP || ratio < 1 / PINCH_STEP) {
        pinch.done = true;
        onStep(ratio > 1 ? 'in' : 'out', pinch.x, pinch.y);
      }
    };
    const touchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };

    let wheel = 0;
    let restUntil = 0;
    const onWheel = (e: WheelEvent) => {
      if (stageRef.current.level === 'dong') return;
      const now = performance.now();
      if (now < restUntil) return;
      wheel += e.deltaY;
      if (Math.abs(wheel) < WHEEL_STEP) return;
      const direction = wheel < 0 ? 'in' : 'out';
      wheel = 0;
      restUntil = now + WHEEL_REST_MS;
      onStep(direction, e.clientX, e.clientY);
    };

    let tap: { x: number; y: number; at: number; taps: boolean } | null = null;
    const down = (e: PointerEvent) => {
      const target = e.target as Element | null;
      // Pins, places and stops answer their own taps.
      tap = e.isPrimary && el.contains(target) && !target?.closest('button, a, input, textarea, .map-marker')
        ? { x: e.clientX, y: e.clientY, at: performance.now(), taps: latest.current.taps } : null;
    };
    const up = (e: PointerEvent) => {
      const t = tap;
      tap = null;
      if (!t || !e.isPrimary || busy.current) return;
      if (Math.hypot(e.clientX - t.x, e.clientY - t.y) > TAP_SLOP_PX || performance.now() - t.at >= TAP_MS) return;
      const now = stageRef.current;
      const at = map.lonLatAt(e.clientX, e.clientY);
      if (!at) return;
      if (now.level === 'nation') return void toSido(at);
      // B, C and D show only their own land: a tap on the blank space around
      // it is a step back, one on the land a step in (B, C) or nothing (D).
      const area = focusArea.current;
      const onLand = !area || (area.code === now.code && areaContains(area, at));
      if (now.level === 'sido') return void (onLand ? toSgg(at) : toNation());
      // As it was when the finger went down: the tap that closes a card doesn't also step.
      if (!t.taps) return;
      if (now.level === 'sgg') {
        if (onLand) void toDong(at);
        else if (area) void toSido(bboxCenter(area.bbox), now.code ?? undefined);
      } else if (!onLand) void outToSgg();
    };

    el.addEventListener('touchstart', touchStart, { capture: true, passive: true });
    el.addEventListener('touchmove', touchMove, { capture: true, passive: true });
    el.addEventListener('touchend', touchEnd, { capture: true, passive: true });
    el.addEventListener('touchcancel', touchEnd, { capture: true, passive: true });
    el.addEventListener('wheel', onWheel, { capture: true, passive: true });
    el.addEventListener('pointerdown', down, true);
    el.addEventListener('pointerup', up, true);
    return () => {
      el.removeEventListener('touchstart', touchStart, true);
      el.removeEventListener('touchmove', touchMove, true);
      el.removeEventListener('touchend', touchEnd, true);
      el.removeEventListener('touchcancel', touchEnd, true);
      el.removeEventListener('wheel', onWheel, true);
      el.removeEventListener('pointerdown', down, true);
      el.removeEventListener('pointerup', up, true);
    };
  }, [mapEl, active, map, toNation, toSido, toSgg, toDong, outToSgg]);

  return { stage, areaStage, areaViewport: landing, title: stageTitle(stage) };
}

/**
 * What each step holds back: A, B and C are fixed fits (no dragging, and a
 * pinch or wheel steps instead of zooming, 2026-12-09); only D moves freely.
 * A pin's card on A or B zooms in to the pin; C is close enough already.
 */
function stageLockOf(stage: MapStage): StageLock {
  const fixed = stage.level !== 'dong';
  return { pan: fixed, zoom: fixed, place: stage.level === 'nation' || stage.level === 'sido' };
}

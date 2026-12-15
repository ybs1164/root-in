import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { metersPerPixel, type Bbox, type LonLat, type MapViewport } from '../domain/districtMap';
import {
  NATION_BBOX, areaStageOf, fitBboxOf, fitMpp, fitViewport, settleAction, stageTitle, viewportCenter,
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
/** A tap on A or B: no further than this from where it went down, and quicker than a long press. */
const TAP_SLOP_PX = 10;
const TAP_MS = 450;
/** Room the step's name takes under the search bar, on top of the usual padding. */
const TITLE_ROOM_PX = 68;

let areas: StaticAdminAreaService | null = null;
/** The area files on the main thread (the worker has its own copy for drawing). */
export const areaService = () => (areas ??= new StaticAdminAreaService());

/**
 * A tapped sticker or ping opens D this close on it (meters per CSS pixel,
 * street level — about 370m across a phone, 2026-12-11).
 */
const CLOSE_MPP = 0.73;

/** A square box around `at` that fits the padded `box` at `mpp`. */
function closeBbox(at: LonLat, box: { width: number; height: number; padding: MapPadding }, mpp: number): Bbox {
  const w = Math.max(box.width - box.padding.left - box.padding.right, 40);
  const h = Math.max(box.height - box.padding.top - box.padding.bottom, 40);
  const half = (mpp * Math.min(w, h)) / 2;
  const dLat = half / 110_540;
  const dLon = half / (111_320 * Math.cos((at[1] * Math.PI) / 180));
  return { west: at[0] - dLon, east: at[0] + dLon, south: at[1] - dLat, north: at[1] + dLat };
}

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
 * 시군구, D one of its 읍면동. A tap on the land steps in, one on the blank
 * space around it steps back; pinching and the wheel only zoom the step in
 * and back out to its fit. A move the app makes to a place (a search, a pin,
 * a route) lands in C.
 */
export function useMapStage({ map, viewport, mapEl, padding, active, taps }: Options): {
  stage: MapStage;
  areaStage: AreaStage;
  /**
   * The screen to draw the areas for: the step's fit (where it lands), kept
   * on A, B and C while they're zoomed so the shapes and their colours stay
   * as they are; null before the first step and once D has landed (the map's own).
   */
  areaViewport: MapViewport | null;
  title: string;
  /** Straight to D for the 읍면동 under a place (close on it, or the whole 읍면동); true once landed there. */
  diveTo: (at: LonLat, close?: boolean) => Promise<boolean>;
  /** B for the 시도 under a place, fitted. */
  toSido: (at: LonLat) => Promise<void>;
  /** C for the 시군구 under a place, fitted. */
  toSgg: (at: LonLat) => Promise<void>;
} {
  const [stage, setStageState] = useState<MapStage>({ level: 'sgg', code: null, name: '', bbox: null, floorMpp: null });
  // What the area worker splits: set as a step's move ends, so the old split stays up while it glides.
  const [areaStage, setAreaStage] = useState<AreaStage>({ level: 'sgg' });
  // Where the step is fitted: what its areas are drawn for, gliding there and zoomed in or out after.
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
  // The step's fit: the farthest out the user may zoom (in meters per pixel).
  const floor = useRef<number | null>(null);
  // The app's moves of the map seen so far (`StagedCourseMap.appMoves`): a rest after none is the user's.
  const seenMoves = useRef(0);

  /** The user may zoom out to `floorMpp` and no further (the map is at `mpp` now). */
  const holdFloor = useCallback((floorMpp: number, mpp: number) => {
    floor.current = floorMpp;
    latest.current.map?.holdZoomOut(floorMpp / mpp);
  }, []);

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
    const view = viewportRef.current;
    const mpp = view ? metersPerPixel(view) : NaN;
    fitted.current = view ? { center: viewportCenter(view), mpp } : null;
    seenMoves.current = current.appMoves();
    // D is drawn for the screen as it zooms (its roads and colours change with it); A, B and C for their fit.
    if (next.level === 'dong') setLanding(null);
    // Fitted: zoom in as close as wanted, out only back to here.
    if (Number.isFinite(mpp)) holdFloor(mpp, mpp);
    return mpp;
  }, [fitBox, setStage, holdFloor]);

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

  /**
   * Straight to D for the 읍면동 under `at`, from any step (a tapped sticker
   * or ping pin on C, close on the place; where I am when the map first
   * opens, the whole 읍면동 — 2026-12-11); resolves true once it has landed.
   */
  const diveTo = useCallback(async (at: LonLat, close = true): Promise<boolean> => {
    const ask = ++lookup.current;
    const sgg = await areaService().sggAt(at);
    const dong = sgg ? await areaService().dongAt(sgg.code, at) : null;
    if (!sgg || !dong || ask !== lookup.current) return false;
    focusArea.current = dong;
    const bbox = fitBboxOf(dong);
    const next: MapStage = { level: 'dong', code: dong.code, name: dong.name, bbox, floorMpp: null,
      sgg: { code: sgg.code, name: sgg.name, bbox: fitBboxOf(sgg) } };
    // Glides in close on the place (not the whole 읍면동), but may still zoom out to the 읍면동's fit.
    const box = fitBox();
    const fit = fitMpp(bbox, box);
    const mpp = await step(next, close ? closeBbox(at, box, Math.min(CLOSE_MPP, fit)) : bbox);
    const now = stageRef.current as MapStage;
    if (!mpp || now !== next) return false;
    const floorMpp = Math.max(fit, mpp);
    setStage({ ...next, floorMpp });
    holdFloor(floorMpp, mpp);
    return true;
  }, [setStage, step, fitBox, holdFloor]);

  /** Back from D to its 시군구, fitted again. */
  const outToSgg = useCallback(async () => {
    const was = stageRef.current;
    if (was.level !== 'dong') return;
    const ask = ++lookup.current;
    // By its code: the middle of its box may be another 시군구's (종로구 is an L).
    const sgg = await areaOf({ level: 'sgg', code: was.sgg.code });
    if (ask !== lookup.current) return;
    focusArea.current = sgg;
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
    setLanding(fitViewport(next.bbox, fitBox()));
    const view = viewportRef.current;
    if (view) holdFloor(Math.max(fitMpp(next.bbox, fitBox()), metersPerPixel(view)), metersPerPixel(view));
  }, [setStage, fitBox, holdFloor]);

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
    setLanding(fitViewport(bbox, fitBox()));
    latest.current.map?.setStageLock(stageLockOf(next));
    holdFloor(floor, mpp);
  }, [fitBox, setStage, holdFloor]);

  // The map at rest after the user (or the app, outside a step) moved it.
  useEffect(() => {
    if (!viewport || !active || busy.current || !map) return;
    const moves = map.appMoves();
    const by = moves === seenMoves.current ? 'user' : 'app';
    seenMoves.current = moves;
    const action = settleAction(stageRef.current, viewport, fitted.current, by, floor.current);
    const mpp = metersPerPixel(viewport);
    if (action.kind === 'refit') {
      // Back out at the fit but dragged off it: glide back into place, the same step.
      const now = stageRef.current;
      const bbox = now.level === 'nation' ? NATION_BBOX : now.bbox;
      if (bbox) void step(now, bbox);
      return;
    }
    if (action.kind === 'toSido') {
      const now = stageRef.current;
      void toSido(action.at, now.level === 'sgg' ? now.code ?? undefined : undefined);
    }
    // Where the app moved to, not the screen's middle: a card glides its place below it.
    else if (action.kind === 'refocusSido') void holdSido(map.appTarget() ?? action.at);
    else if (action.kind === 'toSgg' || action.kind === 'refocusSgg') void holdSgg(map.appTarget() ?? action.at, mpp);
    else if (action.kind === 'outToSgg') void outToSgg();
  }, [viewport, active, map, step, toSido, holdSido, holdSgg, outToSgg]);

  // Taps on the map step (pinches and wheels only zoom the step itself).
  useEffect(() => {
    const el = mapEl.current;
    if (!el || !active || !map) return;
    let tap: { x: number; y: number; at: number; taps: boolean } | null = null;
    const down = (e: PointerEvent) => {
      const target = e.target as Element | null;
      // Pins, places and stops answer their own taps.
      tap = e.isPrimary && el.contains(target) && !target?.closest('button, a, input, textarea, .map-marker')
        ? { x: e.clientX, y: e.clientY, at: performance.now(), taps: latest.current.taps } : null;
    };
    const up = async (e: PointerEvent) => {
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
      // The step's own land, by its code (looked up afresh if the one kept is another's).
      const kept = focusArea.current;
      const area = kept && kept.code === now.code ? kept : await areaOf(now);
      if (area && stageRef.current === now) focusArea.current = area;
      if (stageRef.current !== now) return;
      const onLand = !!area && areaContains(area, at);
      if (now.level === 'sido') return void (onLand ? toSgg(at) : toNation());
      // As it was when the finger went down: the tap that closes a card doesn't also step.
      if (!t.taps) return;
      if (now.level === 'sgg') {
        if (onLand) void toDong(at);
        else if (area) void toSido(bboxCenter(area.bbox), now.code ?? undefined);
      } else if (!onLand) void outToSgg();
    };

    el.addEventListener('pointerdown', down, true);
    el.addEventListener('pointerup', up, true);
    return () => {
      el.removeEventListener('pointerdown', down, true);
      el.removeEventListener('pointerup', up, true);
    };
  }, [mapEl, active, map, toNation, toSido, toSgg, toDong, outToSgg]);

  return { stage, areaStage, areaViewport: landing, title: stageTitle(stage), diveTo, toSido, toSgg };
}

/** A step's own area (the land it shows), by its code; null if it can't be loaded. */
async function areaOf(stage: { level: string; code?: string | null; sgg?: { code: string } }): Promise<AdminArea | null> {
  const code = stage.code;
  if (!code) return null;
  const service = areaService();
  const sidoList = await service.sidoList();
  if (stage.level === 'sido') return sidoList.find((a) => a.code === code) ?? null;
  if (stage.level === 'sgg') {
    const sido = sidoList.find((a) => code.startsWith(a.code));
    return sido ? (await service.sggList(sido.code)).find((a) => a.code === code) ?? null : null;
  }
  if (stage.level === 'dong' && stage.sgg) return (await service.dongList(stage.sgg.code)).find((a) => a.code === code) ?? null;
  return null;
}

/**
 * What each step holds back: nothing by hand (2026-12-10) — every step
 * zooms and drags, though never out past its fit (`holdZoomOut`).
 * A pin's card on A or B zooms in to the pin; C is close enough already.
 */
function stageLockOf(stage: MapStage): StageLock {
  return { pan: false, zoom: false, place: stage.level === 'nation' || stage.level === 'sido' };
}

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, type ReactNode, type Ref, type RefObject } from 'react';
import { clampView, fitView, MAX_ZOOM, minZoom, zoomAbout, type AtlasView, type Room } from '../domain/atlas';
import { createGroupPingElement, type GroupPingMark } from '../map/courseMap';
import { markKey, useAtlas } from '../hooks/useAtlas';
import { useDaySlide } from '../hooks/useDaySlide';
import type { MapPoint } from '../domain/miniMap';
import MiniMap from './MiniMap';
import EmptyMark from './EmptyMark';
import GroupLines, { type GroupLine, type LinesHandle } from './GroupLines';

export interface AtlasHandle {
  /** Glide to these marks (`member|seq`), clear of `pad` (title over them, the member row under). */
  fit(keys: string[], pad: Room, glideMs?: number): void;
  /** Glide one mark into the middle of the screen less `pad`, at least a little zoomed in. */
  focus(key: string, pad: Room): void;
}

/** Under the title, over the member row: what dragging keeps the canvas around. */
const ROOM_TOP = 100;
const ROOM_BOTTOM = 120;
const GLIDE_MS = 500;
const easeInOutSine = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;

/**
 * The day's whiteboard (its 꾸미기): a square on the canvas, from BOARD_AT to
 * BOARD_AT + BOARD px at zoom 1 each way — past the canvas on every side, so
 * there's room to doodle around the islands. The doodles are kept as
 * fractions of it, so it stays put and the same size whatever the zoom.
 */
export const ATLAS_BOARD = { at: -200, size: 1200 } as const;
/** The trash a dragged sticker or text box goes to: this far over the screen's bottom (px). */
const BOARD_TRASH_UP = 260;
/** A doodle piece on the board: a finger on one is the board's, not the map's. */
const PIECE = '.decor__sticker, .decor__text';

/** After the last move, how long the ground stays one GPU picture (then it's drawn sharp at the new zoom). */
const SETTLE_MS = 160;
/** A mouse wheel's notch eases in over a few frames: this much of what's left each frame. */
const WHEEL_EASE = 0.3;

/**
 * We Now's group map as an atlas (docs/plan-group-atlas.md): on the white page
 * (the faint Korea behind went 2026-12-07), one TODAY-style island per region, the members' pings over them. One
 * finger drags, two pinch (a wheel or a trackpad zooms on a computer), a
 * flick glides on. The ground (the islands) is one layer moved and
 * scaled by a transform alone; the pings are the same markers the real map
 * draws, kept their own size and moved to their spots every change, so the
 * lines (`GroupLines`), the photo panel's thread and the taps that find them
 * on screen work as they did. Taps are App's (it hears them on `rootRef`).
 */
interface GroupAtlasProps {
  marks: GroupPingMark[];
  lines: GroupLine[];
  handle: Ref<AtlasHandle>;
  rootRef: RefObject<HTMLDivElement | null>;
  /** The day's doodles, on the ground (moved and scaled with it, under the lines and pins). */
  board?: ReactNode;
  /**
   * A doodle tool is out. Under the pen one finger is the pen's and two
   * still move and zoom the map ('pen'); with stickers or text, fingers on a
   * piece are the board's and bare board moves the map as ever ('pieces').
   */
  lock?: 'pen' | 'pieces' | null;
  /** Nobody pinged that day (and it's read): no islands — the empty mark instead. */
  empty?: boolean;
  /** The day shown ('YYYY-MM-DD'): paging it slides the map in from the arrow's side. */
  day?: string;
  /** The next day is being read: what's shown stays, dimmed, till it's in. */
  waiting?: boolean;
}

export default function GroupAtlas({ marks, lines, handle, rootRef, board, lock = null, empty = false, day = '', waiting = false }: GroupAtlasProps) {
  const atlas = useAtlas(marks);
  const boardEl = useRef<HTMLDivElement>(null);
  const lockRef = useRef(lock);
  lockRef.current = lock;
  const root = useRef<HTMLDivElement | null>(null);
  // The land only shifts a little and never goes see-through (fading it showed
  // the white page behind); the day's own things — lines, names, pins, the
  // empty mark — come in from the arrow's side, fading up.
  useDaySlide(day, root, { targets: (el) => el.querySelectorAll(':scope > .group-atlas__ground'), distance: 0.08, fade: false });
  useDaySlide(day, root, { targets: (el) => el.querySelectorAll(':scope > :not(.group-atlas__ground)'), distance: 0.3 });
  const ground = useRef<HTMLDivElement>(null);
  const pins = useRef<HTMLDivElement>(null);
  const names = useRef<HTMLDivElement>(null);
  const view = useRef<AtlasView | null>(null);
  const glide = useRef(0);
  const linesRef = useRef<LinesHandle>(null);
  /** Each mark's canvas spot, for the lines (read in `paint`, which mustn't change with it). */
  const spotsRef = useRef(atlas.spots);
  spotsRef.current = atlas.spots;
  /** Per mark, its marker's centre less its spot on screen: the markers keep their size, so this holds at any zoom. */
  const offsets = useRef(new Map<string, MapPoint>());
  const settle = useRef(0);
  const { width, height } = atlas.plan;
  // A leg from one island to another crosses the country, not a street: dotted.
  const legs = useMemo(
    () =>
      lines.map((line) => ({
        ...line,
        jumps: Array.from({ length: Math.max(0, line.count - 1) }, (_, k) => atlas.islandOf.get(markKey(line.member, k)) !== atlas.islandOf.get(markKey(line.member, k + 1))),
      })),
    [lines, atlas.islandOf],
  );

  const room = useCallback((): Room => {
    const el = root.current;
    return { left: 0, top: ROOM_TOP, right: el?.clientWidth ?? window.innerWidth, bottom: (el?.clientHeight ?? window.innerHeight) - ROOM_BOTTOM };
  }, []);

  /** Moves the ground and every pin and name to the view (no React render: this runs every frame of a drag). */
  const paint = useCallback(() => {
    const v = view.current;
    if (!v) return;
    if (ground.current) ground.current.style.transform = `translate3d(${v.x}px, ${v.y}px, 0) scale(${v.zoom})`;
    // The board's trash stays on screen, its own size (it's inside the scaled ground).
    // Only while a tool is out: set every frame of every drag, they restyled all the doodles.
    const b = boardEl.current;
    const box = root.current;
    if (b && box && lockRef.current) {
      b.style.setProperty('--trash-x', `${((box.clientWidth / 2 - v.x) / v.zoom - ATLAS_BOARD.at).toFixed(1)}px`);
      b.style.setProperty('--trash-y', `${((box.clientHeight - BOARD_TRASH_UP - v.y) / v.zoom - ATLAS_BOARD.at).toFixed(1)}px`);
      b.style.setProperty('--unzoom', String(1 / v.zoom));
    }
    for (const layer of [pins.current, names.current]) {
      for (const el of layer?.children ?? []) {
        const node = el as HTMLElement;
        const x = Number(node.dataset.x) * v.zoom + v.x;
        const y = Number(node.dataset.y) * v.zoom + v.y;
        node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      }
    }
    // The lines in the same frame as the pins, from the view (no reading the page back).
    linesRef.current?.draw((member, seq) => {
      const key = markKey(member, seq);
      const at = spotsRef.current.get(key);
      const off = offsets.current.get(key);
      if (!at || !off) return null;
      return [Math.round((at.x * v.zoom + v.x + off.x) * 10) / 10, Math.round((at.y * v.zoom + v.y + off.y) * 10) / 10];
    });
  }, []);

  /**
   * The view is moving: the ground is one GPU picture slid and scaled as it
   * goes (redrawing the islands at every step of a pinch is what
   * stuttered), then, once still, drawn again sharp at the zoom it ended on.
   */
  const moving = useCallback(() => {
    const el = root.current;
    if (!el) return;
    el.classList.add('is-moving');
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => el.classList.remove('is-moving'), SETTLE_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(settle.current), []);

  const show = useCallback(
    (next: AtlasView) => {
      const before = view.current;
      view.current = clampView(next, width, height, room());
      const now = view.current;
      if (before && (before.x !== now.x || before.y !== now.y || before.zoom !== now.zoom)) moving();
      paint();
    },
    [width, height, room, paint, moving],
  );

  /** A zoom kept in reach before it's anchored: clamped after, the spot under the fingers would slide away at the ends. */
  const zoomIn = useCallback((zoom: number) => Math.min(MAX_ZOOM, Math.max(minZoom(width, height, room()), zoom)), [width, height, room]);

  const stop = () => cancelAnimationFrame(glide.current);
  const glideTo = useCallback(
    (target: AtlasView, ms = GLIDE_MS) => {
      stop();
      const to = clampView(target, width, height, room());
      const from = view.current ?? to;
      // The canvas point in the middle of the screen moves evenly; the zoom eases in log space (an even push in or out).
      const r = room();
      const mid = { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
      const [a, b] = [from, to].map((v) => ({ x: (mid.x - v.x) / v.zoom, y: (mid.y - v.y) / v.zoom }));
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / Math.max(1, ms));
        const k = easeInOutSine(t);
        const zoom = Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * k);
        const c = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
        view.current = { zoom, x: mid.x - c.x * zoom, y: mid.y - c.y * zoom };
        moving();
        paint();
        if (t < 1) glide.current = requestAnimationFrame(step);
      };
      glide.current = requestAnimationFrame(step);
    },
    [width, height, room, paint, moving],
  );

  useImperativeHandle(
    handle,
    () => ({
      fit(keys, pad, glideMs) {
        const el = root.current;
        const points = keys.map((k) => atlas.spots.get(k)).filter((p) => !!p);
        const now = view.current ?? { zoom: 1, x: 0, y: 0 };
        const target = el && fitView(points, { width: el.clientWidth, height: el.clientHeight }, pad, now);
        if (target) glideTo(target, glideMs);
      },
      focus(key, pad) {
        const el = root.current;
        const p = atlas.spots.get(key);
        if (!el || !p) return;
        const now = view.current ?? { zoom: 1, x: 0, y: 0 };
        const zoom = Math.max(now.zoom, 1.2);
        const mid = { x: pad.left + (el.clientWidth - pad.left - pad.right) / 2, y: pad.top + (el.clientHeight - pad.top - pad.bottom) / 2 };
        glideTo({ zoom, x: mid.x - p.x * zoom, y: mid.y - p.y * zoom }, 420);
      },
    }),
    [atlas.spots, glideTo],
  );

  /**
   * Where each marker's centre stands from its spot (what the lines join):
   * read once when the markers are made, not every frame. Needs the view
   * (the markers in place); without one yet, the first view measures.
   */
  const measure = useCallback(() => {
    const v = view.current;
    const layer = pins.current;
    if (!v || !layer) return;
    paint();
    for (const ping of layer.querySelectorAll<HTMLElement>('.group-ping')) {
      const key = markKey(ping.dataset.member ?? '', Number(ping.dataset.seq));
      const at = spotsRef.current.get(key);
      if (!at) continue;
      const r = ping.getBoundingClientRect();
      offsets.current.set(key, { x: r.left + r.width / 2 - (at.x * v.zoom + v.x), y: r.top + r.height / 2 - (at.y * v.zoom + v.y) });
    }
    paint();
  }, [paint]);

  // The pins: the real map's markers, rebuilt when the marks change (picking someone fades the rest, a tap marks one).
  useLayoutEffect(() => {
    const layer = pins.current;
    if (!layer) return;
    layer.replaceChildren(
      ...marks.flatMap((mark) => {
        const at = atlas.spots.get(markKey(mark.member, mark.seq));
        if (!at) return [];
        const wrap = document.createElement('div');
        wrap.className = 'group-atlas__mark';
        wrap.dataset.x = String(at.x);
        wrap.dataset.y = String(at.y);
        // As on the real map: faces over pins, photos over those, the picked member's over the rest, the tapped one over all.
        wrap.style.zIndex = String((mark.face || mark.faces?.length ? 3 : 2) + (mark.photos?.length ? 2 : 0) + (mark.faded ? 0 : 4) + (mark.selected ? 8 : 0));
        wrap.append(createGroupPingElement(mark));
        return [wrap];
      }),
    );
    offsets.current = new Map();
    measure();
  }, [marks, atlas.spots, measure]);

  // The first view: everything in, readable (App glides from here when it fits the group).
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    if (!view.current) {
      const all = [...atlas.spots.values()];
      const start = fitView(all, { width: el.clientWidth, height: el.clientHeight }, { left: 76, right: 76, top: 150, bottom: 204 }, { zoom: 1, x: 0, y: 0 });
      view.current = start ?? { zoom: 1, x: 0, y: 0 };
    }
    show(view.current);
    if (!offsets.current.size && pins.current?.childElementCount) measure();
  });

  // Gestures: drag, pinch, wheel; a flick glides on.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const fingers = new Map<number, { x: number; y: number }>();
    const held = new Set<number>();
    let pinch: { d: number; mid: { x: number; y: number }; view: AtlasView } | null = null;
    let fling = { vx: 0, vy: 0, at: 0 };
    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const twoOf = () => {
      const [a, b] = [...fingers.values()];
      return { d: Math.hypot(b.x - a.x, b.y - a.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // Stickers or text out: a finger on a piece (and any finger while one
      // holds a piece — its pinch) is the board's; bare board moves the map.
      if (lockRef.current === 'pieces' && (held.size || (e.target as Element | null)?.closest(PIECE))) {
        held.add(e.pointerId);
        return;
      }
      stop();
      fingers.set(e.pointerId, local(e));
      fling = { vx: 0, vy: 0, at: performance.now() };
      if (fingers.size === 2 && view.current) pinch = { ...twoOf(), view: view.current };
      // Under the pen the doodle layer has the finger (its capture must stay its own).
      if (lockRef.current === 'pen') return;
      // Moves past the edge still reach here; a pointer that's already gone can't be captured (and needn't be).
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };
    const move = (e: PointerEvent) => {
      const last = fingers.get(e.pointerId);
      const v = view.current;
      if (!last || !v) return;
      const p = local(e);
      fingers.set(e.pointerId, p);
      if (fingers.size >= 2 && pinch) {
        const now = twoOf();
        const zoomed = zoomAbout(pinch.view, zoomIn(pinch.view.zoom * (now.d / pinch.d)), pinch.mid);
        show({ zoom: zoomed.zoom, x: zoomed.x + now.mid.x - pinch.mid.x, y: zoomed.y + now.mid.y - pinch.mid.y });
        return;
      }
      // One finger under the pen is the pen's.
      if (lockRef.current === 'pen') return;
      const [dx, dy] = [p.x - last.x, p.y - last.y];
      const t = performance.now();
      const dt = Math.max(1, t - fling.at);
      // Smoothed speed (px/ms) of the last moves, for the glide after a flick.
      fling = { vx: fling.vx * 0.6 + (dx / dt) * 0.4, vy: fling.vy * 0.6 + (dy / dt) * 0.4, at: t };
      show({ ...v, x: v.x + dx, y: v.y + dy });
    };
    const up = (e: PointerEvent) => {
      held.delete(e.pointerId);
      if (!fingers.delete(e.pointerId)) return;
      if (fingers.size < 2) pinch = null;
      if (fingers.size || pinch || lockRef.current === 'pen') return;
      // A flick: glide on, slowing, unless the finger stopped before it lifted.
      if (performance.now() - fling.at > 80) return;
      let { vx, vy } = fling;
      const step = () => {
        const v = view.current;
        if (!v || Math.hypot(vx, vy) < 0.02) return;
        show({ ...v, x: v.x + vx * 16, y: v.y + vy * 16 });
        vx *= 0.92;
        vy *= 0.92;
        glide.current = requestAnimationFrame(step);
      };
      glide.current = requestAnimationFrame(step);
    };
    // A mouse wheel's notches: the zoom they're heading to and the spot they zoom about, eased in a frame at a time.
    let wheelTo: { zoom: number; at: { x: number; y: number } } | null = null;
    // The wheel's frame: if anything else took the glide (a touch, a fit), the wheel's easing is over.
    let wheelFrame = -1;
    const wheelStep = () => {
      const v = view.current;
      if (!v || !wheelTo) return;
      const left = Math.log(wheelTo.zoom / v.zoom);
      const zoom = Math.abs(left) < 0.004 ? wheelTo.zoom : v.zoom * Math.exp(left * WHEEL_EASE);
      show(zoomAbout(v, zoom, wheelTo.at));
      if (zoom === wheelTo.zoom) wheelTo = null;
      else wheelFrame = glide.current = requestAnimationFrame(wheelStep);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = view.current;
      if (!v) return;
      const r = el.getBoundingClientRect();
      const at = { x: e.clientX - r.left, y: e.clientY - r.top };
      // A trackpad pinch comes as a ctrl+wheel in small steps, many a frame: straight on.
      if (e.ctrlKey) {
        stop();
        wheelTo = null;
        show(zoomAbout(v, zoomIn(v.zoom * Math.exp(-e.deltaY * 0.01)), at));
        return;
      }
      // A mouse wheel comes in big notches (lines on some): each adds to where the zoom is heading.
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      const going = !!wheelTo && glide.current === wheelFrame;
      wheelTo = { zoom: zoomIn((going && wheelTo ? wheelTo.zoom : v.zoom) * Math.exp(-dy * 0.0015)), at };
      if (!going) {
        stop();
        wheelFrame = glide.current = requestAnimationFrame(wheelStep);
      }
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    const resized = new ResizeObserver(() => view.current && show(view.current));
    resized.observe(el);
    return () => {
      stop();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      resized.disconnect();
    };
  }, [show, zoomIn]);

  return (
    <div
      ref={(el) => {
        root.current = el;
        rootRef.current = el;
      }}
      className={`group-atlas${waiting ? ' is-waiting' : ''}${empty ? ' is-empty' : ''}`}
      aria-busy={waiting || undefined}
      aria-label="그룹 지도"
    >
      <div ref={ground} className="group-atlas__ground" style={{ width, height }}>
        {!empty && atlas.islands.map((island) => (
          <div
            key={island.key}
            className="group-atlas__island"
            style={{ left: island.at.x - island.size / 2, top: island.at.y - island.size / 2, width: island.size, height: island.size }}
          >
            {island.parts.length ? <MiniMap parts={island.parts} /> : <span className="group-atlas__blob" />}
          </div>
        ))}
        {board && (
          <div ref={boardEl} className="group-atlas__board" style={{ left: ATLAS_BOARD.at, top: ATLAS_BOARD.at, width: ATLAS_BOARD.size, height: ATLAS_BOARD.size }}>
            {board}
          </div>
        )}
      </div>
      <GroupLines lines={legs} handle={linesRef} />
      <div ref={names} className="group-atlas__names" aria-hidden>
        {atlas.islands.map(
          (island) =>
            island.name && (
              <span key={island.key} className="group-atlas__name" data-x={island.at.x} data-y={island.at.y + island.size * 0.27}>
                {island.name}
              </span>
            ),
        )}
      </div>
      <div ref={pins} className="group-atlas__pins" />
      {/* Fixed on the screen, not on the ground: it says the day is empty, wherever the view is. */}
      {empty && (
        <div className="empty-day group-atlas__empty">
          <EmptyMark label="" />
          <p className="empty-day__text">휴식중...</p>
        </div>
      )}
    </div>
  );
}

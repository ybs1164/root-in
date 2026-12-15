import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { getSticker } from '../domain/decor';
import { outlinedSticker, stickerEdgePx } from '../lib/stickerEdge';
import { peelFold, type PeelFold, type StickerDrop } from '../domain/stickerSheets';

/** Less movement than this is a tap on a sticker, not a pull (px). */
const TAP_SLOP = 6;
/** A let-go mid-peel lays the flap back down over this long (ms). */
const UNPEEL_MS = 140;

/** The sticker's die-cut edge, and its paper back, drawn once when a peel starts. */
interface Textures {
  front: HTMLCanvasElement;
  back: HTMLCanvasElement;
  /** Their width on screen, edge included (px). */
  size: number;
}

function makeTextures(img: HTMLImageElement, width: number, colours: { edge: string; back: string }): Textures {
  const dpr = window.devicePixelRatio || 1;
  const { canvas: front } = outlinedSticker(img, width * dpr, stickerEdgePx(width) * dpr, colours.edge);
  const back = Object.assign(document.createElement('canvas'), { width: front.width, height: front.height });
  const bc = back.getContext('2d')!;
  bc.drawImage(front, 0, 0);
  bc.globalCompositeOperation = 'source-in';
  bc.fillStyle = colours.back;
  bc.fillRect(0, 0, back.width, back.height);
  return { front, back, size: front.width / dpr };
}

/** One sticker on its way off a sheet. */
interface Peel {
  key: string;
  stickerId: string;
  pointerId: number;
  /** Where the finger came down, and the sticker's centre, width and turn on the sheet (client px). */
  startX: number;
  startY: number;
  cx: number;
  cy: number;
  width: number;
  rotate: number;
  img: HTMLImageElement;
  textures: Textures | null;
  colours: { fold: string; shadow: string };
  phase: 'press' | 'peel' | 'free';
  dx: number;
  dy: number;
  /** Sideways lean while carried, from how fast it moves. */
  tilt: number;
  /** Let go already (a peel still laying back down): a second release is ignored. */
  released?: boolean;
}

/**
 * The page-turn: the part of the sticker still stuck, then the lifted part
 * mirrored over the fold line, showing its paper back with a soft shadow,
 * darker where it bends.
 */
function drawPeel(canvas: HTMLCanvasElement, p: Peel, fold: PeelFold | null) {
  const ctx = canvas.getContext('2d');
  if (!ctx || !p.textures) return;
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const { front, back, size } = p.textures;
  const place = (tex: HTMLCanvasElement) => {
    ctx.save();
    ctx.translate(p.cx, p.cy);
    ctx.rotate((p.rotate * Math.PI) / 180);
    ctx.drawImage(tex, -size / 2, -size / 2, size, size);
    ctx.restore();
  };
  if (!fold) return place(front);
  const { nx, ny, mx, my } = fold;
  // A half-plane past the fold line, toward the pull (side 1) or behind it (-1).
  const far = Math.hypot(canvas.width, canvas.height);
  const halfPlane = (side: 1 | -1) => {
    const [tx, ty] = [-ny * far, nx * far];
    ctx.beginPath();
    ctx.moveTo(mx + tx, my + ty);
    ctx.lineTo(mx - tx, my - ty);
    ctx.lineTo(mx - tx + nx * far * side, my - ty + ny * far * side);
    ctx.lineTo(mx + tx + nx * far * side, my + ty + ny * far * side);
    ctx.closePath();
    ctx.clip();
  };
  ctx.save();
  halfPlane(1);
  place(front);
  ctx.restore();

  // The flap: everything behind the fold, mirrored over it.
  const dot = mx * nx + my * ny;
  ctx.save();
  ctx.transform(1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * ny, 1 - 2 * ny * ny, 2 * dot * nx, 2 * dot * ny);
  halfPlane(-1);
  ctx.shadowColor = p.colours.shadow;
  ctx.shadowBlur = 8;
  place(back);
  ctx.shadowColor = 'transparent';
  // Shading from the bend (dark) to the lifted edge (clear); in the mirrored
  // space, behind the fold is where the flap lies on screen.
  const reach = Math.hypot(p.dx, p.dy) / 2;
  const shade = ctx.createLinearGradient(mx, my, mx - nx * reach, my - ny * reach);
  shade.addColorStop(0, p.colours.fold);
  shade.addColorStop(1, 'transparent');
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = shade;
  ctx.fillRect(mx - far, my - far, far * 2, far * 2);
  ctx.restore();
}

interface Options {
  /** It's off the sheet and in the hand now. */
  onFree?: () => void;
  /** Let go off the sheet at `at` (null: its release was lost, it's put down where last seen). */
  onDrop: (drop: StickerDrop, key: string, at: { x: number; y: number } | null) => void;
  /** Where the peel is drawn (default: the body). A modal dialog's own peel must be inside it. */
  host?: () => Element | null | undefined;
}

/**
 * Pulling a sticker off a printed sheet, for the sticker tool and the shop's
 * try-on alike: it peels toward the pull, page-turn style, then comes away
 * whole and follows the finger. Let go before that and it lays back down.
 * `press` goes on each sticker's pointerdown (the element holds its <img>);
 * `overlay` is drawn anywhere in the caller.
 */
export function useStickerPeel(options: Options) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [lifted, setLifted] = useState<string | null>(null);
  const [carried, setCarried] = useState<Peel | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const freeEl = useRef<HTMLImageElement | null>(null);
  const peel = useRef<Peel | null>(null);
  const frame = useRef(0);
  /** Swallows the click that ends a pull. */
  const pulled = useRef(false);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const sizeCanvas = () => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(window.innerWidth * dpr);
    c.height = Math.round(window.innerHeight * dpr);
  };
  const paint = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const p = peel.current;
      if (p && canvas.current && p.phase === 'peel') drawPeel(canvas.current, p, peelFold(p.cx, p.cy, p.width, p.dx, p.dy));
    });
  };
  /** The carried sticker follows the finger by its style, not a re-render. */
  const moveFree = () => {
    const p = peel.current;
    const el = freeEl.current;
    if (!p || !el) return;
    el.style.left = `${p.cx + p.dx}px`;
    el.style.top = `${p.cy + p.dy}px`;
    el.style.rotate = `${p.rotate + p.tilt}deg`;
  };

  // The moves and the let-go are heard on the window, not just on the
  // sticker: if the browser drops (or never grants) the sticker's pointer
  // capture, a release away from it would otherwise never arrive and the
  // sticker would stay held.
  const unlisten = useRef<(() => void) | null>(null);
  const listen = () => {
    unlisten.current?.();
    const move = (e: PointerEvent) => onMove(e);
    const up = (e: PointerEvent) => onUp(e);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    unlisten.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      unlisten.current = null;
    };
  };
  useEffect(() => () => unlisten.current?.(), []);

  const end = () => {
    unlisten.current?.();
    peel.current = null;
    setLifted(null);
    setCarried(null);
  };

  const dropOf = (p: Peel): StickerDrop => ({ stickerId: p.stickerId, at: { x: p.cx + p.dx, y: p.cy + p.dy }, width: p.width, rotate: p.rotate });

  /** Stick a carried sticker down where it is now (or put it back), for a hold whose release went missing. */
  const finish = (p: Peel) => {
    if (p.phase === 'free' && !p.released) {
      optionsRef.current.onDrop(dropOf(p), p.key, null);
    }
    cancelAnimationFrame(frame.current);
    end();
  };

  const press = (e: ReactPointerEvent<HTMLElement>, key: string, slot: { stickerId: string; rotate: number }) => {
    if (!e.isPrimary) return;
    // A new touch while one is still held means that one's release was lost: settle it first.
    if (peel.current) finish(peel.current);
    const img = e.currentTarget.querySelector('img');
    if (!img) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // A pointer the browser no longer tracks: the moves still come while it's over the sticker.
    }
    pulled.current = false;
    // The picture's own box, unturned: its centre and width.
    const r = e.currentTarget.getBoundingClientRect();
    const width = e.currentTarget.offsetWidth;
    const css = getComputedStyle(e.currentTarget);
    peel.current = {
      key,
      stickerId: slot.stickerId,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      cx: r.left + r.width / 2,
      cy: r.top + r.height / 2,
      width,
      rotate: slot.rotate,
      img,
      textures: null,
      colours: { fold: css.getPropertyValue('--sticker-fold').trim(), shadow: css.getPropertyValue('--sticker-shadow').trim() },
      phase: 'press',
      dx: 0,
      dy: 0,
      tilt: 0,
    };
    listen();
  };

  const onMove = (e: PointerEvent) => {
    const p = peel.current;
    if (!p || p.released || e.pointerId !== p.pointerId) return;
    const [dx, dy] = [e.clientX - p.startX, e.clientY - p.startY];
    const vx = dx - p.dx;
    p.dx = dx;
    p.dy = dy;
    if (p.phase === 'press') {
      if (Math.hypot(dx, dy) <= TAP_SLOP) return;
      pulled.current = true;
      if (p.img.complete && p.img.naturalWidth) {
        const css = getComputedStyle(p.img);
        p.textures = makeTextures(p.img, p.width, {
          edge: css.getPropertyValue('--sticker-edge').trim(),
          back: css.getPropertyValue('--sticker-back').trim(),
        });
        p.phase = 'peel';
        setLifted(p.key);
      } else {
        // Not drawn yet: no page-turn, it just comes away.
        p.phase = 'free';
        setLifted(p.key);
        setCarried({ ...p });
        optionsRef.current.onFree?.();
      }
    }
    if (p.phase === 'peel') {
      if ((peelFold(p.cx, p.cy, p.width, dx, dy)?.progress ?? 0) < 1) return paint();
      // Off the sheet: it pops up whole and is carried from here.
      cancelAnimationFrame(frame.current);
      p.phase = 'free';
      setCarried({ ...p });
      // The sheet drops down out of the way at once, so the drawing shows.
      optionsRef.current.onFree?.();
    }
    p.tilt = Math.max(-10, Math.min(10, p.tilt * 0.8 + vx * 0.5));
    moveFree();
  };

  const onUp = (e: PointerEvent) => {
    const p = peel.current;
    if (!p || p.released || e.pointerId !== p.pointerId) return;
    p.released = true;
    unlisten.current?.();
    if (p.phase === 'press') {
      peel.current = null;
      return; // a tap: the click sticks it down
    }
    const cancelled = e.type === 'pointercancel';
    if (p.phase === 'peel') {
      // Not off yet: the flap lays back down.
      const [fromX, fromY] = [p.dx, p.dy];
      const t0 = performance.now();
      const settle = (now: number) => {
        const k = Math.min(1, (now - t0) / UNPEEL_MS);
        p.dx = fromX * (1 - k);
        p.dy = fromY * (1 - k);
        if (canvas.current) drawPeel(canvas.current, p, peelFold(p.cx, p.cy, p.width, p.dx, p.dy));
        if (k < 1) frame.current = requestAnimationFrame(settle);
        else end();
      };
      frame.current = requestAnimationFrame(settle);
      return;
    }
    // The system took the touch: it goes back on the sheet.
    if (!cancelled) optionsRef.current.onDrop(dropOf(p), p.key, { x: e.clientX, y: e.clientY });
    end();
  };

  const overlay: ReactNode =
    lifted &&
      createPortal(
        <>
          {!carried && <canvas ref={(el) => { canvas.current = el; if (el) { sizeCanvas(); paint(); } }} className="sticker-peel" aria-hidden />}
          {carried && (
            <img
              ref={(el) => {
                freeEl.current = el;
                if (el) moveFree();
              }}
              className="sticker-free"
              src={getSticker(carried.stickerId)?.src}
              style={{ width: `${carried.width}px`, '--edge': `${stickerEdgePx(carried.width)}px` } as CSSProperties}
              alt=""
              draggable={false}
            />
          )}
        </>,
        optionsRef.current.host?.() ?? document.body,
      );

  return {
    /** The spot being peeled or carried: its mark shows on the sheet. */
    lifted,
    press,
    overlay,
    /** A sticker is held, or still laying back down. */
    busy: () => !!peel.current,
    /** Drops the held sticker back on its sheet at once. */
    cancel: () => {
      cancelAnimationFrame(frame.current);
      end();
    },
    /** Whether the click now coming ended a pull (asked once): then it's no tap. */
    wasPull: () => {
      const was = pulled.current;
      pulled.current = false;
      return was;
    },
  };
}

import { RotateCcw } from 'lucide-react';
import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { getSticker } from '../domain/decor';
import type { StickerSheet } from '../domain/stickerSheets';
import DayRouteMap from './DayRouteMap';
import StickerPackBand from './StickerPackBand';

/** A sample day in 서촌 to stick things on: a real map, as a day card draws it. */
const TRY_PLACES: readonly (readonly [number, number])[] = [
  [126.9769, 37.5759],
  [126.9707, 37.5794],
  [126.97, 37.5809],
];
/** Older ones drop off past this, so the map never fills up. */
const MAX_TRIED = 12;
/** The packs are shown big, as in the sticker tool, so their stickers are easy to take. */
const PACK_W = 300;

interface Tried {
  key: number;
  id: string;
  /** Centre, as a share of the map's width and height. */
  x: number;
  y: number;
  /** Width, as a share of the map's width: as big as it was on the pack. */
  w: number;
  rotate: number;
}

/** A sticker taken off a pack, following the finger (screen pixels). */
interface Carried {
  id: string;
  from: string;
  x: number;
  y: number;
  w: number;
  rotate: number;
}

const clamp = (v: number) => Math.min(0.97, Math.max(0.03, v));

const inside = (x: number, y: number, rect: DOMRect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

/**
 * The shop's try-on, as the sticker tool works: the theme's packs big below a
 * small map; a sticker pressed on a pack comes off with the finger and, let go
 * over the map, sticks there at the size it had on the pack. On the map a
 * finger moves it, and dropping it off the map peels it away. Nothing is kept:
 * it is only a look.
 */
export default function StickerTryOn({ packs }: { packs: readonly StickerSheet[] }) {
  const box = useRef<HTMLDivElement | null>(null);
  const next = useRef(0);
  const grab = useRef<{ key: number; dx: number; dy: number } | null>(null);
  const [tried, setTried] = useState<Tried[]>([]);
  const [leaving, setLeaving] = useState<number | null>(null);
  const [carried, setCarried] = useState<Carried | null>(null);
  const [overMap, setOverMap] = useState(false);

  // Taking a sticker off a pack.
  const take = (e: ReactPointerEvent<HTMLElement>, id: string, from: string, rotate: number) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    setCarried({ id, from, x: e.clientX, y: e.clientY, w: r.width, rotate });
  };
  const carry = (e: ReactPointerEvent<HTMLElement>) => {
    if (!carried) return;
    setCarried({ ...carried, x: e.clientX, y: e.clientY });
    const rect = box.current?.getBoundingClientRect();
    setOverMap(!!rect && inside(e.clientX, e.clientY, rect));
  };
  const letGo = (e: ReactPointerEvent<HTMLElement>) => {
    const c = carried;
    setCarried(null);
    setOverMap(false);
    const rect = box.current?.getBoundingClientRect();
    if (!c || !rect || !inside(e.clientX, e.clientY, rect)) return;
    const key = next.current++;
    setTried((all) => [
      ...all.slice(-(MAX_TRIED - 1)),
      { key, id: c.id, x: clamp((e.clientX - rect.left) / rect.width), y: clamp((e.clientY - rect.top) / rect.height), w: c.w / rect.width, rotate: c.rotate },
    ]);
  };

  // Moving one already on the map.
  const down = (e: ReactPointerEvent<HTMLImageElement>, t: Tried) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = { key: t.key, dx: e.clientX - (rect.left + t.x * rect.width), dy: e.clientY - (rect.top + t.y * rect.height) };
    // Picked up: it comes to the top.
    setTried((all) => [...all.filter((o) => o.key !== t.key), t]);
  };
  const move = (e: ReactPointerEvent<HTMLImageElement>) => {
    const g = grab.current;
    const rect = box.current?.getBoundingClientRect();
    if (!g || !rect) return;
    const x = (e.clientX - g.dx - rect.left) / rect.width;
    const y = (e.clientY - g.dy - rect.top) / rect.height;
    setTried((all) => all.map((o) => (o.key === g.key ? { ...o, x, y } : o)));
    setLeaving(inside(e.clientX, e.clientY, rect) ? null : g.key);
  };
  const up = (e: ReactPointerEvent<HTMLImageElement>) => {
    const g = grab.current;
    const rect = box.current?.getBoundingClientRect();
    grab.current = null;
    setLeaving(null);
    if (!g || !rect) return;
    if (!inside(e.clientX, e.clientY, rect)) setTried((all) => all.filter((o) => o.key !== g.key));
    else setTried((all) => all.map((o) => (o.key === g.key ? { ...o, x: clamp(o.x), y: clamp(o.y) } : o)));
  };

  const carriedSticker = carried && getSticker(carried.id);

  return (
    <section className="shop-try">
      <div className="shop-section">
        <h3>지도에 붙여 보기</h3>
        <button className="shop-more shop-try__reset" onClick={() => setTried([])} disabled={!tried.length}>
          <RotateCcw size={14} strokeWidth={2.4} aria-hidden /> 다시
        </button>
      </div>
      <div ref={box} className={`shop-try__map ${overMap ? 'is-over' : ''}`}>
        <DayRouteMap tracks={[{ id: 'try', color: 'var(--accent)', centers: TRY_PLACES }]} />
        {tried.map((t) => {
          const sticker = getSticker(t.id);
          return (
            sticker && (
              <img
                key={t.key}
                className={`shop-try__sticker ${leaving === t.key ? 'is-leaving' : ''}`}
                src={sticker.src}
                alt=""
                draggable={false}
                style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%`, width: `${t.w * 100}%`, rotate: `${t.rotate}deg` }}
                onPointerDown={(e) => down(e, t)}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={up}
              />
            )
          );
        })}
        {!tried.length && <p className="shop-try__hint">아래 팩에서 스티커를 끌어 붙여 보세요</p>}
      </div>

      <div className="shop-try__packs" data-swipe-keep>
        {packs.map((sheet) => (
          <span
            key={sheet.id}
            className="shop-pack shop-pack--live"
            style={{ '--sheet-w': `${PACK_W}px`, '--pack': sheet.color, '--pack-ink': sheet.ink } as CSSProperties}
          >
            <StickerPackBand sheet={sheet} />
            <span className="shop-pack__body">
              {sheet.slots.map((slot, i) => {
                const sticker = getSticker(slot.stickerId);
                const from = `${sheet.id}:${i}`;
                return (
                  sticker && (
                    <span
                      key={i}
                      className={`shop-pack__slot ${carried?.from === from ? 'is-taken' : ''}`}
                      style={{ left: `${slot.x * 100}%`, top: `${slot.y * 100}%`, width: `${slot.size * 100}%`, rotate: `${slot.rotate}deg` }}
                      role="button"
                      aria-label="끌어서 지도에 붙이기"
                      onPointerDown={(e) => take(e, slot.stickerId, from, slot.rotate)}
                      onPointerMove={carry}
                      onPointerUp={letGo}
                      onPointerCancel={() => {
                        setCarried(null);
                        setOverMap(false);
                      }}
                    >
                      <img src={sticker.src} alt="" draggable={false} />
                    </span>
                  )
                );
              })}
            </span>
          </span>
        ))}
      </div>

      {carried && carriedSticker && (
        <img
          className="shop-try__carried"
          src={carriedSticker.src}
          alt=""
          draggable={false}
          style={{ left: carried.x, top: carried.y, width: carried.w, rotate: `${carried.rotate}deg` }}
        />
      )}
    </section>
  );
}

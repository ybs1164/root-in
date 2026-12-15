import { RotateCcw } from 'lucide-react';
import { useRef, useState, type CSSProperties } from 'react';
import { DEFAULT_PEN, EMPTY_DECOR, getSticker, type DayDecor } from '../domain/decor';
import type { StickerDrop, StickerSheet } from '../domain/stickerSheets';
import DayRouteMap from './DayRouteMap';
import DecorLayer from './DecorLayer';
import { useStickerPeel } from './stickerPeel';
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

/**
 * The shop's try-on: the sticker tool itself, on a small map. A sticker peels
 * off its pack with the tool's own page-turn (`useStickerPeel`) and lands on
 * the tool's own layer (`DecorLayer`), so on the map it moves with a finger,
 * grows, shrinks and turns with two, and goes in the trash that shows under
 * the map. Tapped, it sticks in the middle. Nothing is kept: it is only a look.
 */
export default function StickerTryOn({ packs }: { packs: readonly StickerSheet[] }) {
  const board = useRef<HTMLDivElement | null>(null);
  const packsEl = useRef<HTMLDivElement | null>(null);
  const place = useRef<((drop: StickerDrop) => void) | null>(null);
  const [decor, setDecor] = useState<DayDecor>(EMPTY_DECOR);
  const [dragging, setDragging] = useState(false);

  const showBoard = () => board.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const peel = useStickerPeel({
    // The map may be scrolled off above the packs: there's nowhere to stick it then.
    onFree: showBoard,
    onDrop: (drop, _key, at) => {
      // Let go over the packs, it goes back on its sheet, as in the tool.
      const box = packsEl.current?.getBoundingClientRect();
      if (at && box && at.y >= box.top && at.y <= box.bottom) return;
      place.current?.(drop);
    },
    // Inside the shop's dialog: opened from 설정, the body is under the top layer.
    host: () => board.current?.closest('dialog'),
  });

  return (
    <section className="shop-try">
      <div className="shop-section">
        <h3>지도에 붙여 보기</h3>
        <button className="shop-more shop-try__reset" onClick={() => setDecor(EMPTY_DECOR)} disabled={!decor.stickers.length}>
          <RotateCcw size={14} strokeWidth={2.4} aria-hidden /> 다시
        </button>
      </div>
      {/* The layer isn't clipped with the map: a sticker can be dragged off it, to the trash. */}
      <div ref={board} className="shop-try__board" data-swipe-keep>
        <div className="shop-try__map">
          <DayRouteMap tracks={[{ id: 'try', color: 'var(--accent)', centers: TRY_PLACES }]} />
          {!decor.stickers.length && <p className="shop-try__hint">아래 팩에서 스티커를 떼어 붙여 보세요</p>}
        </div>
        <DecorLayer
          decor={decor}
          tool="sticker"
          placeRef={place}
          pen={DEFAULT_PEN}
          onChange={(next) => setDecor({ ...next, stickers: next.stickers.slice(-MAX_TRIED) })}
          onDragging={setDragging}
        />
      </div>

      {/* One pack has nowhere to scroll: a swipe on its paper goes back, like the rest of the page. */}
      <div ref={packsEl} className={`shop-try__packs ${dragging ? 'is-away' : ''}`} data-swipe-keep={packs.length > 1 ? '' : undefined}>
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
                const key = `${sheet.id}:${i}`;
                return (
                  sticker && (
                    <button
                      key={key}
                      className={`sticker-sheet__slot ${peel.lifted === key ? 'is-lifted' : ''}`}
                      style={{ left: `${slot.x * 100}%`, top: `${slot.y * 100}%`, width: `${slot.size * 100}%`, rotate: `${slot.rotate}deg` }}
                      aria-label={`스티커 ${sticker.label}`}
                      data-swipe-keep
                      onPointerDown={(e) => peel.press(e, key, slot)}
                      onClick={() => {
                        if (peel.wasPull()) return;
                        place.current?.({ stickerId: slot.stickerId, rotate: slot.rotate });
                        showBoard();
                      }}
                    >
                      <img src={sticker.src} alt="" draggable={false} />
                    </button>
                  )
                );
              })}
            </span>
          </span>
        ))}
      </div>
      {peel.overlay}
    </section>
  );
}

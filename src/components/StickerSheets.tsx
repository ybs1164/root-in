import { ChevronLeft, ChevronRight, Settings, Star, Store } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { getSticker } from '../domain/decor';
import { SHEET_PULL, SWIPE, swipeCommits } from '../domain/appTabs';
import StickerPackBand from './StickerPackBand';
import StickerShop from './StickerShop';
import { useStickerPeel } from './stickerPeel';
import { loadPackOrder, savePackOrder } from '../services/stickerPackOrderRepository';
import { loadFavoritePacks, saveFavoritePacks } from '../services/stickerPackFavoriteRepository';
import { loadLastPack, saveLastPack } from '../services/stickerPackLastRepository';
import { loadHiddenPacks, saveHiddenPacks } from '../services/stickerPackHiddenRepository';
import { loadAcquiredPacks, saveAcquiredPacks } from '../services/stickerPackOwnedRepository';
import { acquirePack, ownedThemes, shownThemes, toggleHidden } from '../domain/stickerShop';
import { listInk, orderPackGroups, packGroups, squareTarget, themeIcon, themeIconBg, STICKER_SHEETS, type SheetSlot, type StickerDrop, type StickerSheet } from '../domain/stickerSheets';

/** A new sheet slides in this long (ms, matches `sheet-in`). */
const SLIDE_MS = 260;
/** Tucked down, this much of the panel stays up: the row of themes (px, matches `--peek-h`). */
const PEEK_PX = 66;
/** A theme square held this long lifts, to be dragged to a new place (ms). */
const LIFT_MS = 400;
/** Moving more than this before then is a scroll of the row, not a hold (px). */
const LIFT_SLOP = 8;
/** The gap between theme squares (px, matches the CSS). */
const SQUARE_GAP = 10;

/** A theme square held and being dragged along the row. */
type SquareLift = { name: string; from: number; centers: number[]; widths: number[]; dx: number };

/**
 * The packs of the theme in use, one row each (a thumbnail in the band's
 * colour, the name and its number in the theme in the pack's name ink (its
 * band colour when that ink is white), a
 * peek at its stickers), in the big pack's place. A row puts that pack up.
 */
function ThemePackList({
  sheets,
  current,
  onPick,
  only,
}: {
  sheets: StickerSheet[];
  current: number;
  onPick: (index: number) => void;
  /** These packs (by index) instead of the current one's theme: the starred ones. */
  only?: readonly number[];
}) {
  const name = sheets[current]?.name;
  const packs = only
    ? only.flatMap((index) => (sheets[index] ? [{ sheet: sheets[index], index }] : []))
    : sheets.flatMap((sheet, index) => (sheet.name === name ? [{ sheet, index }] : []));
  if (only && !packs.length)
    return (
      <div className="sticker-list__rows sticker-list__rows--empty">
        <p className="sticker-list__empty">
          팩 오른쪽 위 <Star size={15} strokeWidth={2.2} aria-hidden /> 를 눌러
          <br />
          자주 쓰는 팩을 모아 보세요.
        </p>
      </div>
    );
  return (
    <div className="sticker-list__rows" role="list" aria-label={only ? '즐겨찾기 팩 목록' : `${sheets[current]?.label ?? name} 팩 목록`}>
      {packs.map(({ sheet, index }) => {
        // Its number within its own theme (a starred list mixes themes).
        const n = sheets.slice(0, index).filter((s) => s.name === sheet.name).length;
        const [first, ...rest] = sheet.slots.map((sl) => getSticker(sl.stickerId)).filter((st) => !!st);
        const on = index === current;
        return (
          <button
            key={sheet.id}
            role="listitem"
            className="sticker-list__row"
            style={{ '--pack-ink': listInk(sheet) } as CSSProperties}
            aria-label={`${sheet.label ?? sheet.name} ${n + 1}`}
            aria-current={on || undefined}
            onClick={() => onPick(index)}
          >
            <span className="sticker-list__thumb" style={{ '--pack': sheet.color } as CSSProperties} aria-hidden>
              <b />
              {first && <img src={first.src} alt="" draggable={false} />}
            </span>
            <span className="sticker-list__text" aria-hidden>
              <span className="sticker-list__name">
                {sheet.name}
                <small>{n + 1}</small>
              </span>
              <span className="sticker-list__peek">
                {rest.slice(0, 6).map((st, i) => (
                  <img key={i} src={st.src} alt="" draggable={false} />
                ))}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * The sticker tool: a printed sheet of stickers a little below the middle of
 * the screen, `<` `>` (or a sideways swipe on its band or bare paper) to the
 * sheets either side. Pull a sticker and it peels
 * off toward the pull, page-turn style, then comes away and follows the
 * finger; let go and it's stuck on the drawing there. A tap sticks it in the
 * drawing's middle. Once it's off, the sheet drops to the bottom edge (its
 * band showing) and stays there until that band is tapped; let go on it and
 * the sticker goes back. A peeled spot keeps a faint mark of the sticker,
 * from the first lift until the pack next comes up, full again — so at
 * most one spot is ever bare. While it's up, a touch anywhere off it tucks
 * it down (and only the next one puts the tool away), and so does dragging
 * it down by its band or bare paper. It all sits on a low panel (the day
 * shows above, over half the screen), under a row of squares, one per theme
 * with a sticker standing for it; a square brings up that theme's first pack,
 * and `<` `>` page through that theme only. A square held a moment lifts and
 * drags to a new place (the order is kept on this phone). The square of the
 * theme in use tapped again lists that theme's packs in the pack's place. In front of the
 * row, standing still while it scrolls, the store button opens the shop.
 */
export default function StickerSheets({
  onPlace,
  sheets = STICKER_SHEETS,
}: {
  onPlace: (drop: StickerDrop) => void;
  /** The packs to show (the pack editor's try-out passes its own). */
  sheets?: StickerSheet[];
}) {
  // Opens on the pack a sticker was last taken from, that pack itself (not its theme's list).
  const [lastPack] = useState(() => {
    const id = loadLastPack();
    const at = id ? sheets.findIndex((s) => s.id === id) : -1;
    return at >= 0 ? at : null;
  });
  const [index, setIndex] = useState(lastPack ?? 0);
  const [from, setFrom] = useState<'next' | 'prev' | null>(null);
  // The one spot peeled off (its faint mark shows): every sticker is back when the pack comes up again.
  const [taken, setTaken] = useState<string | null>(null);
  // Tucked down to its band at the bottom of the screen, so the drawing (and
  // stickers under the sheet) can be reached; only a tap on it brings it back.
  const [peek, setPeekState] = useState(false);
  const [order, setOrder] = useState(loadPackOrder);
  const [hidden, setHidden] = useState(loadHiddenPacks);
  const [acquired, setAcquired] = useState(loadAcquiredPacks);
  // Single packs starred, and whether the row's star square (them, gathered) is the one in use.
  const [favorites, setFavorites] = useState(loadFavoritePacks);
  const [favMode, setFavMode] = useState(false);
  // Only the themes I have: the defaults and those got from the shop.
  const allThemes = useMemo(() => ownedThemes(orderPackGroups(packGroups(sheets), order), acquired), [sheets, order, acquired]);
  // Themes switched off in the shop's 내 스티커함 leave the row (never all of them).
  const themes = useMemo(() => shownThemes(allThemes, hidden), [allThemes, hidden]);
  // The shop and the page it opens on (its home, or straight to 내 스티커함).
  const [shop, setShop] = useState<'home' | 'mine' | null>(null);
  // The theme's packs as a list in the big pack's place (the squares stay):
  // how the tool opens, and again on its square tapped twice or the pack's
  // band tapped, until a pack is picked (or the square is tapped once more).
  const [listed, setListed] = useState(lastPack === null);
  const squares = useRef<HTMLDivElement | null>(null);
  /** Where a press on the row began (and how far it was scrolled): a swipe through it isn't a tap. */
  const rowPress = useRef<{ x: number; scroll: number } | null>(null);
  const [squareLift, setSquareLift] = useState<SquareLift | null>(null);
  const squareLiftRef = useRef<SquareLift | null>(null);
  squareLiftRef.current = squareLift;
  const squarePress = useRef<{ x: number; y: number; timer: number; lifted: boolean } | null>(null);
  /** Swallows the click that ends a drag of a square. */
  const squareDropped = useRef(false);
  const setPeek = (down: boolean) => {
    setPeekState(down);
    if (!down) setTaken(null);
  };
  const sheetEl = useRef<HTMLDivElement | null>(null);
  const sheetsEl = useRef<HTMLDivElement | null>(null);
  /** Pulling the tucked pack up by its band: where it started and how far down it sits. */
  const raise = useRef<{ id: number; y: number; t: number; down: number; dy: number; on: boolean } | null>(null);
  /** Swallows the click that ends a pull up. */
  const raised = useRef(false);
  const count = sheets.length;
  const sheet = sheets[Math.min(index, count - 1)];
  /** One pack in the theme: nothing for `<` `>` to page to. */
  /** The starred packs still around, as indices, in the order of the packs. */
  const favIndices = useMemo(() => sheets.flatMap((s, i) => (favorites.includes(s.id) ? [i] : [])), [sheets, favorites]);
  /** What `<` `>` page through: the starred packs, or the shown pack's theme. */
  const paging = favMode ? favIndices : sheets.flatMap((s, i) => (s.name === sheet?.name ? [i] : []));
  const alone = !!sheet && paging.length < 2;
  const starred = !!sheet && favorites.includes(sheet.id);
  const toggleStar = () => {
    if (!sheet) return;
    const next = starred ? favorites.filter((id) => id !== sheet.id) : [...favorites, sheet.id];
    setFavorites(next);
    saveFavoritePacks(next);
  };

  // The theme in use was switched off: open on the first one still shown.
  useEffect(() => {
    const first = themes[0]?.packs[0];
    if (!sheet || !first || themes.some((g) => g.name === sheet.name)) return;
    setIndex(first.index);
    setFrom(null);
    setListed(true);
  }, [themes, sheet]);

  // Keep the shown theme's square whole in its row (not half under the fade at either end).
  useEffect(() => {
    const row = squares.current;
    const on = row?.querySelector<HTMLElement>('.sticker-sheets__theme.is-on');
    if (!row || !on) return;
    const [r, o] = [row.getBoundingClientRect(), on.getBoundingClientRect()];
    const edge = 28;
    if (o.left < r.left + edge) row.scrollBy({ left: o.left - r.left - edge, behavior: 'smooth' });
    else if (o.right > r.right - edge) row.scrollBy({ left: o.right - r.right + edge, behavior: 'smooth' });
  }, [sheet?.name]);

  // While a square is held the row mustn't scroll under the finger.
  useEffect(() => {
    const row = squares.current;
    if (!row || !squareLift) return;
    const stop = (e: TouchEvent) => e.preventDefault();
    row.addEventListener('touchmove', stop, { passive: false });
    return () => row.removeEventListener('touchmove', stop);
  }, [squareLift]);

  const pressSquare = (e: ReactPointerEvent<HTMLButtonElement>, name: string) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const press = { x: e.clientX, y: e.clientY, timer: 0, lifted: false };
    press.timer = window.setTimeout(() => {
      const els = [...(squares.current?.querySelectorAll<HTMLElement>('[data-theme-square]') ?? [])];
      const rects = els.map((el) => el.getBoundingClientRect());
      press.lifted = true;
      setSquareLift({
        name,
        from: els.findIndex((el) => el.dataset.themeSquare === name),
        centers: rects.map((r) => r.left + r.width / 2),
        widths: rects.map((r) => r.width),
        dx: 0,
      });
      navigator.vibrate?.(10);
    }, LIFT_MS);
    squarePress.current = press;
    const move = (ev: PointerEvent) => {
      const cur = squarePress.current;
      if (!cur) return;
      if (!cur.lifted) {
        if (Math.hypot(ev.clientX - cur.x, ev.clientY - cur.y) > LIFT_SLOP) done(false);
        return;
      }
      setSquareLift((l) => l && { ...l, dx: ev.clientX - cur.x });
    };
    const done = (drop: boolean) => {
      const cur = squarePress.current;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      squarePress.current = null;
      if (!cur) return;
      window.clearTimeout(cur.timer);
      if (!cur.lifted) return;
      squareDropped.current = true;
      window.setTimeout(() => (squareDropped.current = false), 0);
      const l = squareLiftRef.current;
      setSquareLift(null);
      if (!l || !drop) return;
      const to = squareTarget(l.centers, l.from, l.dx);
      if (to === l.from) return;
      const names = themes.map((g) => g.name);
      names.splice(to, 0, ...names.splice(l.from, 1));
      setOrder(names);
      savePackOrder(names);
    };
    const up = () => done(true);
    const cancel = () => done(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  /** How far each square slides while one is dragged: the held one follows the finger, the rest make room. */
  const squareShift = (i: number): number => {
    const l = squareLift;
    if (!l) return 0;
    if (i === l.from) return l.dx;
    const to = squareTarget(l.centers, l.from, l.dx);
    const room = l.widths[l.from] + SQUARE_GAP;
    if (l.from < to && i > l.from && i <= to) return -room;
    if (to < l.from && i >= to && i < l.from) return room;
    return 0;
  };

  const step = (by: 1 | -1) => {
    // A sticker half off this pack (its release lost, or still laying back
    // down) would otherwise stay drawn over the next pack.
    if (peel.busy()) peel.cancel();
    const theme = paging;
    if (theme.length < 2) return;
    // Unstarred while shown, it's no longer in the starred run: step from where it was.
    const at = theme.indexOf(index);
    const start = at >= 0 ? at : Math.max(0, theme.findIndex((i) => i > index)) - (by > 0 ? 1 : 0);
    setIndex(theme[(((start + by) % theme.length) + theme.length) % theme.length]);
    setFrom(by > 0 ? 'next' : 'prev');
  };
  useEffect(() => {
    if (!from) return;
    const t = window.setTimeout(() => setFrom(null), SLIDE_MS);
    return () => window.clearTimeout(t);
  }, [from, index]);

  // Up, a touch anywhere off the pack (and its arrows) tucks it down. Off
  // the drawing that touch would also put the tool away; here it only tucks
  // (heard first, and stopped), and the next touch out there closes as before.
  useEffect(() => {
    if (peek) return;
    const tuck = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!e.isPrimary || peel.busy() || t?.closest('.sticker-sheets, .sticker-shop, .decor-rail, .color-picker')) return;
      setPeek(true);
      if (t?.closest('.decor')) return; // on the drawing: the touch still picks or moves what it's on
      e.stopPropagation();
      // Nor does its click press what's under it.
      const swallow = (c: MouseEvent) => {
        c.stopPropagation();
        c.preventDefault();
      };
      document.addEventListener('click', swallow, { capture: true, once: true });
      window.setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 500);
    };
    document.addEventListener('pointerdown', tuck, true);
    return () => document.removeEventListener('pointerdown', tuck, true);
  }, [peek]);

  /** Sticks one on, and keeps this pack as the one to open on next time. */
  const placed = (drop: StickerDrop) => {
    onPlace(drop);
    if (sheet) saveLastPack(sheet.id);
  };
  const peel = useStickerPeel({
    // The sheet drops down out of the way at once, so the drawing shows.
    onFree: () => setPeek(true),
    onDrop: (drop, key, at) => {
      // Let go on the tucked-down sheet: it goes back on the sheet.
      const box = sheetEl.current?.getBoundingClientRect();
      if (at && box && at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom) return;
      placed(drop);
      setTaken(key);
    },
  });
  const { lifted } = peel;
  /** A theme's (or the starred run's) pack to jump to: the last one used in it, else its first. */
  const lastUsed = useRef<Record<string, number>>({});
  if (sheet) lastUsed.current[favMode ? '\u2605' : sheet.name] = index;

  /** Shows pack `i`; `list` opens on its theme's list of packs instead of the pack itself. */
  const pickPack = (i: number, list = false) => {
    setListed(list);
    if (i === index) return;
    setIndex(i);
    setFrom(null);
  };

  const slotKey = (i: number) => `${sheet.id}:${i}`;

  const tap = (slot: SheetSlot, i: number) => {
    if (peel.wasPull()) return;
    if (taken === slotKey(i)) return;
    placed({ stickerId: slot.stickerId, rotate: slot.rotate });
    setTaken(slotKey(i));
    setPeek(true);
  };

  // Tucked down, the pack can be dragged up by its band: it follows the
  // finger (never below where it sits) and, let go far or fast enough, comes
  // all the way up; otherwise it drops back down. The move is set on the
  // element straight from the pointer, not by a re-render each frame.
  const placeSheets = (y: number | null, animate: boolean) => {
    const el = sheetsEl.current;
    if (!el) return;
    el.style.transition = animate ? '' : 'none';
    el.style.transform = y === null ? '' : `translateY(${y}px)`;
  };
  const onRaiseDown = (e: ReactPointerEvent) => {
    const el = sheetsEl.current;
    if (!e.isPrimary || !el) return;
    const down = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;
    raise.current = { id: e.pointerId, y: e.clientY, t: performance.now(), down, dy: 0, on: false };
  };
  const onRaiseMove = (e: ReactPointerEvent) => {
    const r = raise.current;
    if (!r || r.id !== e.pointerId) return;
    const dy = e.clientY - r.y;
    if (!r.on) {
      if (Math.abs(dy) < SHEET_PULL.startPx) return;
      r.on = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      // The pack shows again as it comes up with the finger (hidden while tucked).
      sheetsEl.current?.classList.add('is-raising');
    }
    r.dy = Math.min(0, Math.max(-r.down, dy));
    placeSheets(r.down + r.dy, false);
  };
  const onRaiseUp = (e: ReactPointerEvent) => {
    const r = raise.current;
    raise.current = null;
    if (!r || r.id !== e.pointerId || !r.on) return;
    sheetsEl.current?.classList.remove('is-raising');
    raised.current = true;
    window.setTimeout(() => (raised.current = false), 0);
    const velocity = r.dy / Math.max(1, performance.now() - r.t);
    // Either way it glides on from where the finger left it (up, or back down to its band).
    placeSheets(null, true);
    if (swipeCommits(-1, r.dy, r.down, velocity, SHEET_PULL)) setPeek(false);
  };

  // Up, the pack can be dragged down by its band or bare paper the same way:
  // it follows the finger and, let go far or fast enough, tucks down to its
  // band; otherwise it springs back up. Dragged sideways instead, it pages
  // like the arrows: the sheet follows the finger and, let go far or fast
  // enough, the next (or previous) one slides in.
  const lower = useRef<{
    id: number;
    x: number;
    y: number;
    t: number;
    down: number;
    dx: number;
    dy: number;
    on: 'down' | 'side' | null;
  } | null>(null);
  /** Slides the sheet sideways with the finger (null puts it back, gliding when `animate`). */
  const slideSheet = (x: number | null, animate: boolean) => {
    const el = sheetEl.current;
    if (!el) return;
    el.style.transition = animate ? 'translate 0.18s var(--slide-ease), opacity 0.18s var(--slide-ease)' : 'none';
    el.style.translate = x === null ? '' : `${x}px 0`;
    el.style.opacity = x === null ? '' : String(Math.max(0.4, 1 - Math.abs(x) / (el.offsetWidth * 1.5)));
  };
  const lowered = useRef(false);
  const onLowerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const sheetBox = sheetEl.current;
    if (peek || !e.isPrimary || !sheetBox || (e.target as Element).closest('.sticker-sheet__slot')) return;
    // How far down the tucked panel sits: all but its row of themes below the screen.
    // (The row sits `--peek-lift` up: the panel's own bottom padding, 10px + the home bar, and 12px more.)
    const panel = sheetsEl.current;
    const lift = (panel ? parseFloat(getComputedStyle(panel).paddingBottom) || 0 : 0) + 12;
    const down = Math.max(0, (panel?.offsetHeight ?? 0) - PEEK_PX - lift);
    lower.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), down, dx: 0, dy: 0, on: null };
  };
  const onLowerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = lower.current;
    if (!r || r.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - r.x, e.clientY - r.y];
    if (!r.on) {
      const side = Math.abs(dx) > Math.abs(dy);
      if (side ? Math.abs(dx) < SWIPE.startPx : Math.abs(dy) < SHEET_PULL.startPx) return;
      // Only one pack: nothing to page to.
      if (side && count < 2) return;
      r.on = side ? 'side' : 'down';
      r.t = performance.now();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Moves still come while the finger is over the pack.
      }
    }
    if (r.on === 'side') {
      r.dx = dx;
      slideSheet(dx, false);
      return;
    }
    r.dy = Math.max(0, Math.min(r.down, dy));
    placeSheets(r.dy, false);
  };
  const onLowerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = lower.current;
    lower.current = null;
    if (!r || r.id !== e.pointerId || !r.on) return;
    lowered.current = true;
    window.setTimeout(() => (lowered.current = false), 0);
    const cancelled = e.type === 'pointercancel';
    if (r.on === 'side') {
      const velocity = r.dx / Math.max(1, performance.now() - r.t);
      const width = sheetEl.current?.offsetWidth ?? window.innerWidth;
      const dir = r.dx < 0 ? -1 : 1;
      // Pulled left, the next sheet comes in from the right (like `>`).
      if (!cancelled && swipeCommits(dir, r.dx, width, velocity)) step(dir < 0 ? 1 : -1);
      else slideSheet(null, true);
      return;
    }
    const velocity = r.dy / Math.max(1, performance.now() - r.t);
    placeSheets(null, true);
    if (!cancelled && swipeCommits(1, r.dy, r.down, velocity, SHEET_PULL)) setPeek(true);
  };

  if (!sheet) return null;
  return (
    <>
      {/* Tucked down: the whole strip around the band (a little above it, edge to edge) brings the
          pack back up — a tap, or a drag up that the pack follows. */}
      {peek && !lifted && (
        <button
          className="sticker-sheets__catch"
          aria-label="스티커 팩 올리기"
          onPointerDown={onRaiseDown}
          onPointerMove={onRaiseMove}
          onPointerUp={onRaiseUp}
          onPointerCancel={onRaiseUp}
          onClick={(e) => {
            if (raised.current) return;
            // A tap on another theme's square (under this catch) brings the pack up on that theme.
            const square = document
              .elementsFromPoint(e.clientX, e.clientY)
              .find((el) => el instanceof HTMLElement && el.dataset.themeSquare !== undefined) as HTMLElement | undefined;
            const first = square && themes.find((g) => g.name === square.dataset.themeSquare)?.packs[0];
            if (first && first.sheet.name !== sheet.name) pickPack(first.index, true);
            setPeek(false);
          }}
        />
      )}
      <div ref={sheetsEl} className={`sticker-sheets ${peek ? 'is-peek' : ''}`}>
        <div
          className="sticker-sheets__head"
          // Tucked down, the row stays live (it scrolls sideways); a press on
          // it brings the pack up, and on the square in use does only that.
          onPointerDownCapture={(e) => {
            rowPress.current = { x: e.clientX, scroll: squares.current?.scrollLeft ?? 0 };
          }}
          onClickCapture={(e) => {
            // The end of a sideways swipe through the row is no press on what it ended on.
            const press = rowPress.current;
            rowPress.current = null;
            if (press && (Math.abs(e.clientX - press.x) > 8 || Math.abs((squares.current?.scrollLeft ?? 0) - press.scroll) > 2)) {
              e.stopPropagation();
              e.preventDefault();
              return;
            }
            if (!peek) return;
            setPeek(false);
            if ((e.target as Element).closest('.sticker-sheets__theme.is-on')) e.stopPropagation();
          }}
        >
          <button className="sticker-sheets__shop" aria-label="스티커 상점" onClick={() => setShop('home')}>
            <Store size={22} strokeWidth={2.2} aria-hidden />
          </button>
          <div ref={squares} className={`sticker-sheets__themes ${squareLift ? 'is-dragging' : ''}`} data-swipe-keep>
            {/* First in the row: the starred packs, from any theme. */}
            <button
              className={`sticker-sheets__theme sticker-sheets__fav ${favMode ? 'is-on' : ''}`}
              aria-label="즐겨찾기 팩"
              aria-pressed={favMode}
              aria-expanded={favMode ? listed : undefined}
              onClick={() => {
                if (favMode) return setListed((v) => !v);
                setFavMode(true);
                // Straight to a starred pack (the one last shown here); with none, the hint.
                const back = lastUsed.current['\u2605'];
                const to = back !== undefined && favIndices.includes(back) ? back : favIndices[0];
                if (to === undefined) return setListed(true);
                pickPack(to);
              }}
            >
              <Star size={26} strokeWidth={2.2} aria-hidden />
            </button>
            {themes.map((g, i) => {
              const first = g.packs[0];
              const icon = getSticker(themeIcon(g.packs.map((p) => p.sheet)) ?? '');
              const on = !favMode && g.name === sheet.name;
              return (
                <button
                  key={g.name}
                  data-theme-square={g.name}
                  className={`sticker-sheets__theme ${on ? 'is-on' : ''} ${squareLift?.name === g.name ? 'is-lifted' : ''}`}
                  style={{ '--pack': themeIconBg(g.packs.map((p) => p.sheet)) ?? g.color, transform: squareLift ? `translateX(${squareShift(i)}px)` : undefined } as CSSProperties}
                  aria-label={first?.sheet.label ?? g.name}
                  aria-pressed={on}
                  aria-expanded={on ? listed : undefined}
                  onPointerDown={(e) => pressSquare(e, g.name)}
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={() => {
                    if (squareDropped.current || !first) return;
                    if (on) return setListed((v) => !v);
                    setFavMode(false);
                    // Another theme opens straight on a pack: the one last shown in it, else its first.
                    const back = lastUsed.current[g.name];
                    pickPack(back !== undefined && sheets[back]?.name === g.name ? back : first.index);
                  }}
                >
                  {icon && <img src={icon.src} alt="" draggable={false} />}
                </button>
              );
            })}
            {/* At the row's end: straight to 내 스티커함, to hide or reorder these. */}
            <button className="sticker-sheets__mine" aria-label="내 스티커함" onClick={() => setShop('mine')}>
              <Settings size={24} strokeWidth={2.2} aria-hidden />
            </button>
          </div>
        </div>
        {listed ? (
          <ThemePackList sheets={sheets} current={index} onPick={pickPack} only={favMode ? favIndices : undefined} />
        ) : (
        <div className="sticker-sheets__row" style={{ '--pack': sheet.color } as CSSProperties}>
          <button className="sticker-sheets__step" aria-label="이전 스티커 한 장" disabled={alone} onClick={() => step(-1)}>
            <ChevronLeft size={30} strokeWidth={2.2} aria-hidden />
          </button>
          <div
            ref={sheetEl}
            key={sheet.id}
            className={`sticker-sheet ${from ? `is-from-${from}` : ''}`}
            style={{ '--pack': sheet.color, '--pack-ink': sheet.ink } as CSSProperties}
            role="group"
            data-swipe-keep
            aria-label={`스티커 한 장 ${sheet.label ?? sheet.name}`}
            onPointerDown={onLowerDown}
            onPointerMove={onLowerMove}
            onPointerUp={onLowerUp}
            onPointerCancel={onLowerUp}
            // Tucked down: a tap brings it back up. Up: a tap on the band goes back
            // to the list, and one on the bare paper tucks it down.
            onClick={(e) => {
              if (lowered.current) return;
              if (peek) return setPeek(false);
              const t = e.target as Element;
              if (t.closest('.sticker-pack__band')) return setListed(true);
              if (!t.closest('.sticker-sheet__slot')) setPeek(true);
            }}
          >
            <StickerPackBand sheet={sheet} />
            <button
              className={`sticker-sheet__star ${starred ? 'is-on' : ''}`}
              aria-label={starred ? '즐겨찾기에서 빼기' : '즐겨찾기에 담기'}
              aria-pressed={starred}
              // Not a press on the pack: no tuck, no pull, no paging.
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                toggleStar();
              }}
            >
              <Star key={String(starred)} size={24} strokeWidth={2.2} fill={starred ? 'currentColor' : 'none'} aria-hidden />
            </button>
            <div className="sticker-sheet__body">
              {sheet.slots.map((slot, i) => {
                const sticker = getSticker(slot.stickerId);
                if (!sticker) return null;
                const key = slotKey(i);
                return (
                  <button
                    key={key}
                    className={`sticker-sheet__slot ${taken === key ? 'is-used' : ''} ${lifted === key ? 'is-lifted' : ''}`}
                    style={{ left: `${slot.x * 100}%`, top: `${slot.y * 100}%`, width: `${slot.size * 100}%`, rotate: `${slot.rotate}deg` } as CSSProperties}
                    aria-label={`스티커 ${sticker.label}`}
                    disabled={taken === key}
                    onPointerDown={(e) => peel.press(e, key, slot)}
                    onClick={(e) => {
                      // The sheet's own click would tuck it away or bring it back.
                      e.stopPropagation();
                      tap(slot, i);
                    }}
                  >
                    <img src={sticker.src} alt="" draggable={false} />
                  </button>
                );
              })}
            </div>
          </div>
          <button className="sticker-sheets__step" aria-label="다음 스티커 한 장" disabled={alone} onClick={() => step(1)}>
            <ChevronRight size={30} strokeWidth={2.2} aria-hidden />
          </button>
        </div>
        )}
        {peel.overlay}
      </div>
      {/* On the body, over everything the tool sits under (TODAY's ‹ included). */}
      {shop &&
        createPortal(
          <StickerShop
            sheets={sheets}
            startView={shop}
            hidden={hidden}
            acquired={acquired}
            order={order}
            onOrder={(names) => {
              setOrder(names);
              savePackOrder(names);
            }}
            onAcquire={(name) => {
              const next = acquirePack(acquired, name);
              setAcquired(next);
              saveAcquiredPacks(next);
            }}
            onHidden={(name) => {
              const next = toggleHidden(hidden, name, allThemes.map((g) => g.name));
              setHidden(next);
              saveHiddenPacks(next);
            }}
            onClose={() => setShop(null)}
          />,
          document.body,
        )}
    </>
  );
}

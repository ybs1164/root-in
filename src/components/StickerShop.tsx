import { Check, ChevronLeft, Menu, ShoppingBag } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { getSticker } from '../domain/decor';
import { poiStickerUrl } from '../domain/poiAppearance';
import { ownedThemes, ownsPack, saleThemes, shopThemes, trendingThemes, type ShopTheme } from '../domain/stickerShop';
import { arrangeSections, saleGroups, stickerSections, type StickerSection } from '../domain/stickerChoices';
import { pickedBanner } from '../domain/pickedPlaceStickers';
import { orderPackGroups, STICKER_SHEETS, themeIcon, themeIconBg, type StickerSheet } from '../domain/stickerSheets';
import { loadStickerGroupPrefs, saveStickerGroupPrefs, type StickerGroupPrefs } from '../services/placeStickerGroupRepository';
import { swipeCommits, swipeHeading } from '../domain/appTabs';
import { useSwipeBack } from '../hooks/useSwipeBack';
import { slideOff, springBack } from '../lib/swipeSlide';
import CopiedPill from './CopiedPill';
import FittedSticker from './FittedSticker';
import StickerPackBand from './StickerPackBand';
import StickerTryOn from './StickerTryOn';
import PlaceStickerTryOn from './PlaceStickerTryOn';

/** How long a top banner stays before the next one slides in. */
const BANNER_MS = 4000;

/** The width a pack is laid out at: narrower, the band's name and pill would run into each other. */
const PACK_LAYOUT_W = 176;

/**
 * A pack printed small: its band and its stickers where they sit on the sheet.
 * Laid out at one width and zoomed to the one asked for, so a small pack is the
 * same pack shrunk, not a squeezed band. Not touchable.
 */
function ShopPack({ sheet, width }: { sheet: StickerSheet; width: number }) {
  return (
    <span
      className="shop-pack"
      style={
        {
          '--sheet-w': `${PACK_LAYOUT_W}px`,
          zoom: width / PACK_LAYOUT_W,
          '--pack': sheet.color,
          '--pack-ink': sheet.ink,
        } as CSSProperties
      }
      aria-hidden
    >
      <StickerPackBand sheet={sheet} />
      <span className="shop-pack__body">
        {sheet.slots.map((slot, i) => {
          const sticker = getSticker(slot.stickerId);
          return (
            sticker && (
              <span
                key={i}
                className="shop-pack__slot"
                style={{
                  left: `${slot.x * 100}%`,
                  top: `${slot.y * 100}%`,
                  width: `${slot.size * 100}%`,
                  rotate: `${slot.rotate}deg`,
                }}
              >
                <img src={sticker.src} alt="" draggable={false} />
              </span>
            )
          );
        })}
      </span>
    </span>
  );
}

/** A theme's square, as on the sticker tool's row: its icon sticker on its colour. */
function ThemeSquare({ theme }: { theme: ShopTheme }) {
  const icon = getSticker(themeIcon(theme.packs) ?? '');
  return (
    <span className="shop-mine__square" style={{ '--pack': themeIconBg(theme.packs) ?? theme.color } as CSSProperties} aria-hidden>
      {icon && <img src={icon.src} alt="" draggable={false} />}
    </span>
  );
}

/**
 * The place sticker groups on sale as tiles. A group is had on its own and its stickers go on any place.
 */
function GroupTiles({ groups, owned, onOpen }: { groups: readonly StickerSection[]; owned: readonly string[]; onOpen: (group: StickerSection) => void }) {
  return (
    <>
      {groups.map((g) => (
        <button key={g.label} className="shop-place" onClick={() => onOpen(g)}>
          <span className="shop-place__box">
            <FittedSticker kind={g.cover} />
          </span>
          <span>{g.label}</span>
          <small>{owned.includes(g.label) ? '보유' : '무료'}</small>
        </button>
      ))}
    </>
  );
}

/** A theme's banner face: its name, a line about it and three of its stickers on its colour. */
function ThemeBanner({ theme: t }: { theme: ShopTheme }) {
  const stickers = t.packs[0].slots
    .map((s) => getSticker(s.stickerId))
    .filter((s) => !!s)
    .slice(0, 3);
  return (
    <span className="shop-banner__face" style={{ '--pack': t.color, '--pack-ink': t.packs[0].ink } as CSSProperties}>
      <span className="shop-banner__name">{t.name}</span>
      <span className="shop-banner__line">
        {t.label} 스티커 팩
        <br />팩 {t.packs.length}장 · 스티커 {t.count}개
      </span>
      {stickers.map((s, i) => (
        <img key={i} className={`shop-banner__sticker shop-banner__sticker--${i}`} src={s.src} alt="" draggable={false} />
      ))}
    </span>
  );
}

/** A place sticker group's banner face, like a theme's: its title, a line about it and three of its stickers on its colour. */
function GroupBanner({ group }: { group: StickerSection }) {
  const banner = pickedBanner(group.label);
  const shown = [group.cover, ...group.kinds.filter((k) => k !== group.cover)].slice(0, 3);
  return (
    <span className="shop-banner__face" style={{ '--pack': banner?.color ?? 'var(--accent)', '--pack-ink': banner?.ink ?? 'var(--on-accent)' } as CSSProperties}>
      <span className="shop-banner__name">{banner?.name ?? group.label}</span>
      <span className="shop-banner__line">
        장소 스티커
        <br />
        {group.kinds.length}개
      </span>
      {shown.map((k, i) => {
        const src = poiStickerUrl(k);
        return src && <img key={k} className={`shop-banner__sticker shop-banner__sticker--${i} shop-banner__sticker--place`} src={src} alt="" draggable={false} />;
      })}
    </span>
  );
}

/** A pack row's square and name: one tap opens the theme's packs below it. */
function PackRowHead({ theme, open, onToggle }: { theme: ShopTheme; open: boolean; onToggle: () => void }) {
  return (
    <button className="shop-mine__open" aria-expanded={open} onClick={onToggle}>
      <ThemeSquare theme={theme} />
      <span className="shop-mine__text shop-mine__name">{theme.label}</span>
    </button>
  );
}

/** The packs of an opened row, in a row to swipe through. */
function PackRowPacks({ theme }: { theme: ShopTheme }) {
  return (
    <div className="shop-mine__packs" data-swipe-keep>
      {theme.packs.map((p) => (
        <ShopPack key={p.id} sheet={p} width={104} />
      ))}
    </div>
  );
}

/** A place sticker group's row head: its own sticker on a pale square, its name and how many. */
function GroupRowHead({ section, open, onToggle }: { section: StickerSection; open: boolean; onToggle: () => void }) {
  return (
    <button className="shop-mine__open" aria-expanded={open} onClick={onToggle}>
      <span className="shop-mine__square shop-mine__square--place" aria-hidden>
        <FittedSticker kind={section.cover} />
      </span>
      <span className="shop-mine__text">{section.label}</span>
    </button>
  );
}

/** An opened group's stickers, in their fixed order. */
function GroupRowKinds({ section }: { section: StickerSection }) {
  return (
    <div className="shop-mine__kinds">
      {section.kinds.map((k) => (
        <FittedSticker key={k} kind={k} />
      ))}
    </div>
  );
}

/** Height of one row of the lists in 내 스티커함, for working out where a dragged row lands. */
const ROW_H = 68;

/**
 * 내 팩 / 내 스티커: my shown rows, each with a grip (three lines) to drag it up
 * or down — the others make way, and letting go keeps the order — and
 * '숨기기' to hide it. The last one shown can't be hidden. A row's head opens
 * what's in it below.
 */
function SortRows<T>({
  items,
  keyOf,
  nameOf,
  head,
  body,
  onHide,
  onOrder,
}: {
  items: readonly T[];
  keyOf: (item: T) => string;
  nameOf: (item: T) => string;
  head: (item: T, open: boolean, toggle: () => void) => ReactNode;
  body: (item: T) => ReactNode;
  onHide: (key: string) => void;
  onOrder: (keys: string[]) => void;
}) {
  const [drag, setDrag] = useState<{
    from: number;
    startY: number;
    dy: number;
  } | null>(null);
  // The one row opened (closed while a row is dragged: the drag counts in rows of one height).
  const [open, setOpen] = useState<string | null>(null);
  const to = drag ? Math.max(0, Math.min(items.length - 1, drag.from + Math.round(drag.dy / ROW_H))) : -1;
  const shift = (i: number) => {
    if (!drag || i === drag.from) return 0;
    if (drag.from < i && i <= to) return -ROW_H;
    if (to <= i && i < drag.from) return ROW_H;
    return 0;
  };
  const drop = () => {
    if (drag && to !== drag.from) {
      const keys = items.map(keyOf);
      keys.splice(to, 0, ...keys.splice(drag.from, 1));
      onOrder(keys);
    }
    setDrag(null);
  };
  return (
    <ul className={`shop-mine shop-mine--packs ${drag ? 'is-sorting' : ''}`}>
      {items.map((t, i) => {
        const key = keyOf(t);
        return (
          <li
            key={key}
            className={drag?.from === i ? 'is-lifted' : ''}
            style={{
              translate: `0 ${drag?.from === i ? drag.dy : shift(i)}px`,
            }}
          >
            <div className="shop-mine__row">
              <button
                className="shop-mine__grip"
                data-swipe-keep
                aria-label={`${nameOf(t)} 순서 바꾸기`}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setOpen(null);
                  setDrag({ from: i, startY: e.clientY, dy: 0 });
                }}
                onPointerMove={(e) => setDrag((d) => (d ? { ...d, dy: e.clientY - d.startY } : d))}
                onPointerUp={drop}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={(e) => {
                  const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
                  const at = i + by;
                  if (!by || at < 0 || at >= items.length) return;
                  e.preventDefault();
                  const keys = items.map(keyOf);
                  keys.splice(at, 0, ...keys.splice(i, 1));
                  onOrder(keys);
                }}
              >
                <Menu size={20} strokeWidth={2.2} aria-hidden />
              </button>
              {head(t, open === key, () => setOpen((o) => (o === key ? null : key)))}
              <button className="shop-mine__hide" disabled={items.length < 2} onClick={() => onHide(key)}>
                숨기기
              </button>
            </div>
            {open === key && body(t)}
          </li>
        );
      })}
    </ul>
  );
}

/** 숨긴 팩 / 숨긴 스티커: the hidden rows, each to open or bring back with '보이기'. */
function HiddenRows<T>({
  items,
  keyOf,
  head,
  body,
  onShow,
  empty,
}: {
  items: readonly T[];
  keyOf: (item: T) => string;
  head: (item: T, open: boolean, toggle: () => void) => ReactNode;
  body: (item: T) => ReactNode;
  onShow: (key: string) => void;
  empty: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (!items.length) return <p className="shop-mine__empty">{empty}</p>;
  return (
    <ul className="shop-mine shop-mine--packs">
      {items.map((t) => {
        const key = keyOf(t);
        return (
          <li key={key}>
            <div className="shop-mine__row">
              {head(t, open === key, () => setOpen((o) => (o === key ? null : key)))}
              <button className="shop-mine__hide" onClick={() => onShow(key)}>
                보이기
              </button>
            </div>
            {open === key && body(t)}
          </li>
        );
      })}
    </ul>
  );
}

const packHead = (t: ShopTheme, open: boolean, toggle: () => void) => <PackRowHead theme={t} open={open} onToggle={toggle} />;
const packBody = (t: ShopTheme) => <PackRowPacks theme={t} />;
const groupHead = (g: StickerSection, open: boolean, toggle: () => void) => <GroupRowHead section={g} open={open} onToggle={toggle} />;
const groupBody = (g: StickerSection) => <GroupRowKinds section={g} />;

const VIEW_TITLES = {
  mine: '내 스티커함',
  packs: '스티커 팩',
  places: '색다른 장소 스티커',
} as const;

/**
 * The place sticker groups on sale: the hand-drawn sets (free for now; '무료
 * 받기' adds one to 스티커 선택). The ones that come with the app are mine
 * already and not shown in the shop, like the default packs.
 */
const SALE_GROUPS: readonly StickerSection[] = saleGroups();

type View = 'home' | 'mine' | 'packs' | 'places';
type Detail = { kind: 'pack'; theme: ShopTheme } | { kind: 'group'; group: StickerSection };

/**
 * The sticker shop (시안 B, 문구점 진열대), opened from the store button in
 * front of the sticker tool's row of themes: a banner per theme to swipe
 * through, then shelves — sticker packs and place sticker sets — and every
 * pack below. A pack or set opens as its own page (a pack's has its stickers
 * to try on a map); the bag goes to
 * 내 스티커함, where my themes can be switched off for the sticker tool. Only
 * themes beyond the defaults are on sale, free for now ('무료 받기' adds one
 * to mine); the only place set is in use.
 * An open dialog: Esc, the phone's back button and a left-to-right swipe step back one page.
 */
export default function StickerShop({
  onClose,
  hidden,
  onHidden,
  acquired,
  onAcquire,
  order,
  onOrder,
  startView = 'home',
  sheets = STICKER_SHEETS,
}: {
  /** The themes in the order I put them (the sticker tool's squares follow it). */
  order: readonly string[];
  /** The page it opens on. */
  startView?: 'home' | 'mine';
  onOrder: (names: string[]) => void;
  onClose: () => void;
  /** Themes got from the shop (the defaults are mine anyway). */
  acquired: readonly string[];
  /** Get a theme on sale (free for now): it joins my stickers. */
  onAcquire: (name: string) => void;
  /** Themes switched off in 내 스티커함. */
  hidden: readonly string[];
  onHidden: (name: string) => void;
  sheets?: StickerSheet[];
}) {
  const themes = useMemo(() => shopThemes(sheets), [sheets]);
  // On sale: everything but the default themes. Mine: the defaults and what I got.
  const forSale = useMemo(() => saleThemes(themes), [themes]);
  // My packs in the order of the sticker tool's squares; hidden ones apart.
  const mine = useMemo(() => orderPackGroups(ownedThemes(themes, acquired), order), [themes, acquired, order]);
  const shownMine = mine.filter((t) => !hidden.includes(t.name));
  const hiddenMine = mine.filter((t) => hidden.includes(t.name));
  const [mineTab, setMineTab] = useState<'shown' | 'hidden'>('shown');
  // 내 스티커함's index: sticker packs or place stickers.
  const [mineIndex, setMineIndex] = useState<'packs' | 'places'>('packs');
  // The place sticker groups as I arranged them (스티커 선택 reads the same, this phone only).
  const [groupPrefs, setGroupPrefs] = useState(loadStickerGroupPrefs);
  const [groupTab, setGroupTab] = useState<'shown' | 'hidden'>('shown');
  // 지금 뜨는 스티커: packs or place sticker groups.
  const [rankTab, setRankTab] = useState<'packs' | 'places'>('packs');
  const groups = useMemo(() => arrangeSections(stickerSections(groupPrefs.owned), groupPrefs.order), [groupPrefs.owned, groupPrefs.order]);
  const ownsGroup = (g: StickerSection) => groupPrefs.owned.includes(g.label);
  const shownGroups = groups.filter((g) => !groupPrefs.hidden.includes(g.label));
  const hiddenGroups = groups.filter((g) => groupPrefs.hidden.includes(g.label));
  const changeGroups = (next: StickerGroupPrefs) => {
    setGroupPrefs(next);
    saveStickerGroupPrefs(next);
  };
  const toggleGroup = (label: string) => {
    const hide = !groupPrefs.hidden.includes(label);
    // The last group shown stays: 스티커 선택 always has something to pick.
    if (hide && shownGroups.length < 2) return;
    changeGroups({
      ...groupPrefs,
      hidden: hide ? [...groupPrefs.hidden, label] : groupPrefs.hidden.filter((l) => l !== label),
    });
  };
  const owns = (t: ShopTheme) => ownsPack(t.name, acquired);
  const [notice, setNotice] = useState<string | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  const [view, setView] = useState<View>(startView);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [banner, setBanner] = useState(0);
  const bannerRow = useRef<HTMLDivElement | null>(null);

  // The pages lie over one another, the one to go back to under each: opened
  // straight on 내 스티커함 that's the bottom one, and back goes to the stickers, not the shop.
  const pages: { key: string; view: View; detail: Detail | null }[] = [{ key: 'base', view: startView, detail: null }];
  if (view !== startView) pages.push({ key: view, view, detail: null });
  if (detail) pages.push({ key: 'detail', view, detail });

  const dialogEl = useRef<HTMLDialogElement | null>(null);
  /** The page on top, or on the bottom one the whole shop. */
  const topPage = () => (pages.length > 1 ? [...(dialogEl.current?.querySelectorAll<HTMLElement>('.shop-page') ?? [])].pop() : null) ?? dialogEl.current;
  const leaving = useRef(false);
  /** One page back: the top one slides off to the right from `fromPx` (where a swipe let go of it), the last one with the shop. */
  const back = (fromPx = 0) => {
    const el = topPage();
    if (leaving.current || !el) return;
    leaving.current = true;
    slideOff(el, fromPx, () => {
      leaving.current = false;
      if (detail) setDetail(null);
      else if (view !== startView) setView(startView);
      else onClose();
    });
  };
  const swipeBack = useSwipeBack(() => back(), true, { target: topPage, commit: (_el, fromPx) => back(fromPx) });
  const backRef = useRef(back);
  backRef.current = back;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') backRef.current();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  // 지금 뜨는 스티커 pages 팩 ↔ 장소 by its switch or a sideways swipe, the list following the finger.
  const rankPane = useRef<HTMLDivElement | null>(null);
  const [rankMoved, setRankMoved] = useState(false);
  const showRank = (tab: 'packs' | 'places') => {
    if (tab === rankTab) return;
    setRankMoved(true);
    setRankTab(tab);
  };
  const rankDrag = useRef<{ id: number; x: number; y: number; t: number; dx: number; on: boolean } | null>(null);
  /** A swipe just ended: its click isn't a tap on the row under it. */
  const rankSwiped = useRef(false);
  const endRank = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = rankDrag.current;
    if (!r || r.id !== e.pointerId) return;
    rankDrag.current = null;
    const pane = rankPane.current;
    if (!r.on || !pane) return;
    rankSwiped.current = true;
    window.setTimeout(() => (rankSwiped.current = false), 0);
    const velocity = r.dx / Math.max(1, performance.now() - r.t);
    const dir = rankTab === 'packs' ? -1 : 1;
    if (e.type !== 'pointercancel' && swipeCommits(dir, r.dx, pane.offsetWidth, velocity)) showRank(dir < 0 ? 'places' : 'packs');
    else springBack(pane, r.dx);
  };
  const rankSwipe = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!e.isPrimary || e.button > 0) return;
      rankDrag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), dx: 0, on: false };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      const r = rankDrag.current;
      const pane = rankPane.current;
      if (!r || r.id !== e.pointerId || !pane) return;
      const dx = e.clientX - r.x;
      const dir = rankTab === 'packs' ? -1 : 1;
      if (!r.on) {
        const heading = swipeHeading(dx, e.clientY - r.y, { decidePx: 8, slope: 1 });
        if (heading === null) return;
        if (heading !== dir) return void (rankDrag.current = null);
        r.on = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Moves still come while the finger is over the list.
        }
      }
      r.dx = dir < 0 ? Math.min(0, dx) : Math.max(0, dx);
      pane.style.translate = `${r.dx}px 0`;
    },
    onPointerUp: endRank,
    onPointerCancel: endRank,
    onClickCapture: (e: ReactMouseEvent) => {
      if (!rankSwiped.current) return;
      rankSwiped.current = false;
      e.stopPropagation();
      e.preventDefault();
    },
  };

  const featured = forSale.slice(0, 4);
  // One banner's step is its width plus the gap, not the row's width (that has the side padding).
  const bannerStep = (row: HTMLDivElement) => {
    const [a, b] = row.children as unknown as HTMLElement[];
    return b ? b.offsetLeft - a.offsetLeft : Math.max(1, row.clientWidth);
  };
  const onBannerScroll = () => {
    const row = bannerRow.current;
    if (!row) return;
    const i = Math.round(row.scrollLeft / Math.max(1, bannerStep(row)));
    setBanner(Math.min(Math.max(0, i), featured.length - 1));
  };
  // Held by a finger, the banners stay put; let go, the wait starts over.
  const [bannerHeld, setBannerHeld] = useState(false);
  const onHome = view === 'home' && !detail;
  useEffect(() => {
    if (!onHome || bannerHeld || featured.length < 2) return;
    const id = window.setTimeout(() => {
      const row = bannerRow.current;
      if (!row) return;
      const next = (banner + 1) % featured.length;
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      row.scrollTo({ left: next * bannerStep(row), behavior: still ? 'auto' : 'smooth' });
    }, BANNER_MS);
    return () => window.clearTimeout(id);
  }, [onHome, bannerHeld, banner, featured.length]);

  const page = (view: View, detail: Detail | null) => (
    <>
      <header className="sticker-shop__head">
        <button className="sticker-shop__back" aria-label={detail || view !== 'home' ? '뒤로' : '닫기'} onClick={() => back()}>
          <ChevronLeft size={26} strokeWidth={2.2} aria-hidden />
        </button>
        {detail?.kind === 'pack' ? (
          <h2>{detail.theme.label}</h2>
        ) : detail ? (
          <h2 className="sticker-shop__title-ko">{detail.group.label}</h2>
        ) : view === 'home' ? (
          <h2>STICKER SHOP</h2>
        ) : (
          <h2 className="sticker-shop__title-ko">{VIEW_TITLES[view]}</h2>
        )}
        {view === 'home' && !detail && (
          <button className="sticker-shop__bag" aria-label="내 스티커함" onClick={() => setView('mine')}>
            <ShoppingBag size={22} strokeWidth={2.2} aria-hidden />
          </button>
        )}
      </header>

      {detail?.kind === 'pack' ? (
        <>
          <div key={`pack-${detail.theme.name}`} className="sticker-shop__scroll">
            <div className="shop-detail__hero">
              <span className="shop-banner">
                <ThemeBanner theme={detail.theme} />
              </span>
            </div>
            <StickerTryOn packs={detail.theme.packs} />
          </div>
          <div className="shop-detail__bar">
            {owns(detail.theme) ? (
              <button className="shop-btn" disabled>
                <Check size={18} strokeWidth={2.4} aria-hidden /> 구매 완료
              </button>
            ) : (
              <button
                className="shop-btn"
                onClick={() => {
                  onAcquire(detail.theme.name);
                  setNotice('내 스티커에 추가했어요');
                }}
              >
                무료 받기
              </button>
            )}
          </div>
        </>
      ) : detail ? (
        <>
          <div key={`group-${detail.group.label}`} className="sticker-shop__scroll">
            <div className="shop-detail__hero">
              <span className="shop-banner">
                <GroupBanner group={detail.group} />
              </span>
            </div>
            <PlaceStickerTryOn key={detail.group.label} kinds={detail.group.kinds} cover={detail.group.cover} />
          </div>
          <div className="shop-detail__bar">
            {ownsGroup(detail.group) ? (
              <button className="shop-btn" disabled>
                <Check size={18} strokeWidth={2.4} aria-hidden /> 보유 중
              </button>
            ) : (
              <button
                className="shop-btn"
                onClick={() => {
                  changeGroups({ ...groupPrefs, owned: [...groupPrefs.owned, detail.group.label] });
                  setNotice('내 스티커에 추가했어요');
                }}
              >
                무료 받기
              </button>
            )}
          </div>
        </>
      ) : view === 'home' ? (
        <div key={view} className="sticker-shop__scroll">
          <div
            ref={bannerRow}
            className="shop-banners"
            data-swipe-keep
            onScroll={onBannerScroll}
            onPointerDown={() => setBannerHeld(true)}
            onPointerUp={() => setBannerHeld(false)}
            onPointerCancel={() => setBannerHeld(false)}
            onPointerLeave={() => setBannerHeld(false)}
            onTouchStart={() => setBannerHeld(true)}
            onTouchEnd={() => setBannerHeld(false)}
            onTouchCancel={() => setBannerHeld(false)}
          >
            {featured.map((t) => (
              <button key={t.name} className="shop-banner" onClick={() => setDetail({ kind: 'pack', theme: t })}>
                <ThemeBanner theme={t} />
              </button>
            ))}
          </div>
          <div className="shop-banners__dots" aria-hidden>
            {featured.map((t, i) => (
              <i key={t.name} className={i === banner ? 'is-on' : ''} />
            ))}
          </div>

          <div className="shop-section">
            <h3>오늘의 추천 팩</h3>
            <button className="shop-more" onClick={() => setView('packs')}>
              더보기
            </button>
          </div>
          <div className="shop-shelf" data-swipe-keep>
            {forSale.map((t) => (
              <button key={t.name} className="shop-shelf__pack" onClick={() => setDetail({ kind: 'pack', theme: t })}>
                <ShopPack sheet={t.packs[0]} width={108} />
                <span className="shop-meta">
                  <span>{t.label}</span>
                  <b>{owns(t) ? '보유' : '무료'}</b>
                </span>
              </button>
            ))}
          </div>

          <div className="shop-section">
            <h3>색다른 장소 스티커</h3>
            <button className="shop-more" onClick={() => setView('places')}>
              더보기
            </button>
          </div>
          <div className="shop-shelf" data-swipe-keep>
            <GroupTiles groups={SALE_GROUPS} owned={groupPrefs.owned} onOpen={(group) => setDetail({ kind: 'group', group })} />
          </div>

          {/* Swiped sideways anywhere here: 팩 ↔ 장소. Right from 팩, the first, is the screen's swipe back. */}
          <div className="shop-trend" data-swipe-keep={rankTab === 'places' ? '' : undefined} {...rankSwipe}>
            <div className="shop-section">
              <h3>지금 뜨는 스티커</h3>
              <span className="shop-tabs" role="tablist" aria-label="지금 뜨는 스티커 보기">
                <button role="tab" aria-selected={rankTab === 'packs'} className={rankTab === 'packs' ? 'is-on' : ''} onClick={() => showRank('packs')}>
                  팩
                </button>
                <button role="tab" aria-selected={rankTab === 'places'} className={rankTab === 'places' ? 'is-on' : ''} onClick={() => showRank('places')}>
                  장소
                </button>
              </span>
            </div>
            <div key={rankTab} ref={rankPane} className={rankMoved ? `shop-trend__pane is-${rankTab}` : 'shop-trend__pane'}>
              {rankTab === 'places' && !SALE_GROUPS.length ? (
                <p className="shop-mine__empty">새 장소 스티커를 준비 중이에요.</p>
              ) : rankTab === 'places' ? (
                <ol className="shop-rank">
                  {trendingThemes(SALE_GROUPS).map((g, i) => (
                    <li key={g.label}>
                      <button className="shop-rank__row" onClick={() => setDetail({ kind: 'group', group: g })}>
                        <span className={`shop-rank__no ${i < 3 ? 'is-top' : ''}`}>{i + 1}</span>
                        <span className="shop-mine__square shop-mine__square--place" aria-hidden>
                          <FittedSticker kind={g.cover} />
                        </span>
                        <span className="shop-mine__text">
                          {g.label}
                          <small>장소 스티커</small>
                        </span>
                        <b className="shop-rank__own">{ownsGroup(g) ? '보유' : '무료'}</b>
                      </button>
                    </li>
                  ))}
                </ol>
              ) : (
                <ol className="shop-rank">
                  {trendingThemes(forSale).map((t, i) => (
                    <li key={t.name}>
                      <button className="shop-rank__row" onClick={() => setDetail({ kind: 'pack', theme: t })}>
                        <span className={`shop-rank__no ${i < 3 ? 'is-top' : ''}`}>{i + 1}</span>
                        <ThemeSquare theme={t} />
                        <span className="shop-mine__text">
                          {t.label}
                          <small>스티커 팩</small>
                        </span>
                        <b className="shop-rank__own">{owns(t) ? '보유' : '무료'}</b>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      ) : view === 'packs' ? (
        <div key={view} className="sticker-shop__scroll">
          <div className="shop-grid">
            {forSale.map((t) => (
              <button
                key={t.name}
                className="shop-grid__pack"
                style={{ '--pack': t.color } as CSSProperties}
                onClick={() => setDetail({ kind: 'pack', theme: t })}
              >
                <span className={`shop-grid__stack ${t.packs.length > 1 ? 'is-many' : ''}`}>
                  <ShopPack sheet={t.packs[0]} width={150} />
                  {owns(t) && <span className="shop-badge">보유</span>}
                </span>
                <span className="shop-meta">
                  <span>
                    {t.label} <small>{t.packs.length}장</small>
                  </span>
                  <b>{owns(t) ? '' : '무료'}</b>
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : view === 'places' ? (
        <div key={view} className="sticker-shop__scroll">
          <div className="shop-places">
            <GroupTiles groups={SALE_GROUPS} owned={groupPrefs.owned} onOpen={(group) => setDetail({ kind: 'group', group })} />
          </div>
        </div>
      ) : (
        <div key={view} className="sticker-shop__scroll">
          <div className="shop-index" role="tablist" aria-label="내 스티커함">
            <button role="tab" aria-selected={mineIndex === 'packs'} className={mineIndex === 'packs' ? 'is-on' : ''} onClick={() => setMineIndex('packs')}>
              스티커 팩
            </button>
            <button role="tab" aria-selected={mineIndex === 'places'} className={mineIndex === 'places' ? 'is-on' : ''} onClick={() => setMineIndex('places')}>
              장소 스티커
            </button>
          </div>
          {mineIndex === 'packs' ? (
            <>
              <div className="shop-section">
                <h3>스티커 팩</h3>
                <span className="shop-tabs" role="tablist" aria-label="스티커 팩 보기">
                  <button role="tab" aria-selected={mineTab === 'shown'} className={mineTab === 'shown' ? 'is-on' : ''} onClick={() => setMineTab('shown')}>
                    MY
                  </button>
                  <button role="tab" aria-selected={mineTab === 'hidden'} className={mineTab === 'hidden' ? 'is-on' : ''} onClick={() => setMineTab('hidden')}>
                    숨김
                  </button>
                </span>
              </div>
              {mineTab === 'shown' ? (
                <SortRows
                  items={shownMine}
                  keyOf={(t) => t.name}
                  nameOf={(t) => t.label}
                  head={packHead}
                  body={packBody}
                  onHide={onHidden}
                  onOrder={(names) => onOrder([...names, ...hiddenMine.map((t) => t.name)])}
                />
              ) : (
                <HiddenRows items={hiddenMine} keyOf={(t) => t.name} head={packHead} body={packBody} onShow={onHidden} empty="숨긴 팩이 없어요." />
              )}
            </>
          ) : (
            <>
              <div className="shop-section">
                <h3>장소 스티커</h3>
                <span className="shop-tabs" role="tablist" aria-label="장소 스티커 보기">
                  <button role="tab" aria-selected={groupTab === 'shown'} className={groupTab === 'shown' ? 'is-on' : ''} onClick={() => setGroupTab('shown')}>
                    MY
                  </button>
                  <button
                    role="tab"
                    aria-selected={groupTab === 'hidden'}
                    className={groupTab === 'hidden' ? 'is-on' : ''}
                    onClick={() => setGroupTab('hidden')}
                  >
                    숨김
                  </button>
                </span>
              </div>
              {groupTab === 'shown' ? (
                <SortRows
                  items={shownGroups}
                  keyOf={(g) => g.label}
                  nameOf={(g) => g.label}
                  head={groupHead}
                  body={groupBody}
                  onHide={toggleGroup}
                  onOrder={(labels) =>
                    changeGroups({
                      ...groupPrefs,
                      order: [...labels, ...hiddenGroups.map((g) => g.label)],
                    })
                  }
                />
              ) : (
                <HiddenRows items={hiddenGroups} keyOf={(g) => g.label} head={groupHead} body={groupBody} onShow={toggleGroup} empty="숨긴 스티커가 없어요." />
              )}
            </>
          )}
        </div>
      )}

    </>
  );

  return (
    <dialog
      ref={dialogEl}
      open
      className="sticker-shop"
      aria-label="스티커 상점"
      onCancel={(e) => {
        e.preventDefault();
        back();
      }}
      {...swipeBack}
    >
      {pages.map((p, i) => (
        <div key={p.key} className="shop-page" inert={i < pages.length - 1}>
          {page(p.view, p.detail)}
        </div>
      ))}
      <CopiedPill notice={notice} onDone={clearNotice} />
    </dialog>
  );
}

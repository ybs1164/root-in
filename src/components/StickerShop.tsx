import { Check, ChevronLeft, Clock, Menu, ShoppingBag } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { getSticker } from '../domain/decor';
import { poiStickerUrl } from '../domain/poiAppearance';
import { ownedThemes, ownsPack, PLACE_SET_IN_USE, PLACE_SETS, saleThemes, shopThemes, trendingThemes, type PlaceSet, type ShopTheme } from '../domain/stickerShop';
import { orderPackGroups, STICKER_SHEETS, themeIcon, themeIconBg, type StickerSheet } from '../domain/stickerSheets';
import CopiedPill from './CopiedPill';
import StickerPackBand from './StickerPackBand';
import StickerTryOn from './StickerTryOn';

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
      style={{ '--sheet-w': `${PACK_LAYOUT_W}px`, zoom: width / PACK_LAYOUT_W, '--pack': sheet.color, '--pack-ink': sheet.ink } as CSSProperties}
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
                style={{ left: `${slot.x * 100}%`, top: `${slot.y * 100}%`, width: `${slot.size * 100}%`, rotate: `${slot.rotate}deg` }}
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

/** A place set's tile: one of its pictures on a pale square. */
function PlaceFace({ kind }: { kind: string }) {
  const src = poiStickerUrl(kind as Parameters<typeof poiStickerUrl>[0]);
  return <span className="shop-place__face">{src && <img src={src} alt="" draggable={false} />}</span>;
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

/** The place sets as tiles, then one standing for the sets still to come. */
function PlaceTiles({ onOpen }: { onOpen: (set: PlaceSet) => void }) {
  return (
    <>
      {PLACE_SETS.map((set) => (
        <button key={set.id} className="shop-place" onClick={() => onOpen(set)}>
          <span className="shop-place__box">
            <PlaceFace kind="bakery" />
          </span>
          <span>{set.name}</span>
          <small>{set.id === PLACE_SET_IN_USE ? '적용 중' : ''}</small>
        </button>
      ))}
      <div className="shop-place is-soon" aria-label="새 장소 스티커 세트 준비 중">
        <span className="shop-place__box">
          <Clock size={24} strokeWidth={2} aria-hidden />
        </span>
        <span>새 세트</span>
        <small>준비 중</small>
      </div>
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

/** Height of one row of 내 팩, for working out where a dragged row lands. */
const ROW_H = 68;

/**
 * 내 팩: my shown themes, each with a grip (three lines) to drag it up or down
 * — the others make way, and letting go keeps the order — and '숨기기' to move
 * it to 숨긴 팩. The last one shown can't be hidden.
 */
function MyPackList({ themes, onHide, onOrder }: { themes: ShopTheme[]; onHide: (name: string) => void; onOrder: (names: string[]) => void }) {
  const [drag, setDrag] = useState<{
    from: number;
    startY: number;
    dy: number;
  } | null>(null);
  // The one theme opened to show its packs (closed while a row is dragged:
  // the drag counts in rows of one height).
  const [open, setOpen] = useState<string | null>(null);
  const to = drag ? Math.max(0, Math.min(themes.length - 1, drag.from + Math.round(drag.dy / ROW_H))) : -1;
  const shift = (i: number) => {
    if (!drag || i === drag.from) return 0;
    if (drag.from < i && i <= to) return -ROW_H;
    if (to <= i && i < drag.from) return ROW_H;
    return 0;
  };
  const drop = () => {
    if (drag && to !== drag.from) {
      const names = themes.map((t) => t.name);
      names.splice(to, 0, ...names.splice(drag.from, 1));
      onOrder(names);
    }
    setDrag(null);
  };
  return (
    <ul className={`shop-mine shop-mine--packs ${drag ? 'is-sorting' : ''}`}>
      {themes.map((t, i) => (
        <li key={t.name} className={drag?.from === i ? 'is-lifted' : ''} style={{ translate: `0 ${drag?.from === i ? drag.dy : shift(i)}px` }}>
          <div className="shop-mine__row">
            <button
              className="shop-mine__grip"
              aria-label={`${t.label} 순서 바꾸기`}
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
                if (!by || at < 0 || at >= themes.length) return;
                e.preventDefault();
                const names = themes.map((x) => x.name);
                names.splice(at, 0, ...names.splice(i, 1));
                onOrder(names);
              }}
            >
              <Menu size={20} strokeWidth={2.2} aria-hidden />
            </button>
            <PackRowHead theme={t} open={open === t.name} onToggle={() => setOpen((o) => (o === t.name ? null : t.name))} />
            <button className="shop-mine__hide" disabled={themes.length < 2} onClick={() => onHide(t.name)}>
              숨기기
            </button>
          </div>
          {open === t.name && <PackRowPacks theme={t} />}
        </li>
      ))}
    </ul>
  );
}

const VIEW_TITLES = {
  mine: '내 스티커함',
  packs: '스티커 팩',
  places: '장소 스티커',
} as const;

type Detail = { kind: 'pack'; theme: ShopTheme } | { kind: 'place'; set: PlaceSet };

/**
 * The sticker shop (시안 B, 문구점 진열대), opened from the store button in
 * front of the sticker tool's row of themes: a banner per theme to swipe
 * through, then shelves — sticker packs and place sticker sets — and every
 * pack below. A pack or set opens as its own page (a pack's has its stickers
 * to try on a map); the bag goes to
 * 내 스티커함, where my themes can be switched off for the sticker tool. Only
 * themes beyond the defaults are on sale, free for now ('무료 받기' adds one
 * to mine); the only place set is in use.
 * An open dialog: Esc and the phone's back button step back one layer.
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
  const [hiddenOpen, setHiddenOpen] = useState<string | null>(null);
  const owns = (t: ShopTheme) => ownsPack(t.name, acquired);
  const [notice, setNotice] = useState<string | null>(null);
  const clearNotice = useCallback(() => setNotice(null), []);
  const [view, setView] = useState<'home' | 'mine' | 'packs' | 'places'>(startView);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [banner, setBanner] = useState(0);
  const bannerRow = useRef<HTMLDivElement | null>(null);

  const back = () => {
    if (detail) setDetail(null);
    // Opened straight on 내 스티커함, back goes back to the stickers, not the shop.
    else if (view !== 'home' && view !== startView) setView('home');
    else onClose();
  };
  const backRef = useRef(back);
  backRef.current = back;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') backRef.current();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const featured = forSale.slice(0, 4);
  const onBannerScroll = () => {
    const row = bannerRow.current;
    if (row) setBanner(Math.round(row.scrollLeft / Math.max(1, row.clientWidth)));
  };

  return (
    <dialog
      open
      className="sticker-shop"
      aria-label="스티커 상점"
      onCancel={(e) => {
        e.preventDefault();
        back();
      }}
    >
      <header className="sticker-shop__head">
        <button className="sticker-shop__back" aria-label={detail || view !== 'home' ? '뒤로' : '스티커로 돌아가기'} onClick={back}>
          <ChevronLeft size={26} strokeWidth={2.2} aria-hidden />
        </button>
        {detail?.kind === 'pack' ? (
          <h2>{detail.theme.label}</h2>
        ) : detail ? (
          <h2 className="sticker-shop__title-ko">{detail.set.name}</h2>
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
          <div key={`place-${detail.set.id}`} className="sticker-shop__scroll">
            <p className="shop-sheet__note">지도와 그룹 섬의 장소가 이 그림으로 보여요.</p>
            <div className="shop-section">
              <h3>장소 그림</h3>
              <small>{detail.set.kinds.length}종</small>
            </div>
            <div className="shop-sheet__kinds">
              {detail.set.kinds.map((k) => (
                <PlaceFace key={k} kind={k} />
              ))}
            </div>
          </div>
          <div className="shop-detail__bar">
            <button className="shop-btn" disabled>
              <Check size={18} strokeWidth={2.4} aria-hidden /> 적용 중
            </button>
          </div>
        </>
      ) : view === 'home' ? (
        <div key={view} className="sticker-shop__scroll">
          <div ref={bannerRow} className="shop-banners" data-swipe-keep onScroll={onBannerScroll}>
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
            <h3>장소 스티커</h3>
            <button className="shop-more" onClick={() => setView('places')}>
              더보기
            </button>
          </div>
          <div className="shop-shelf" data-swipe-keep>
            <PlaceTiles onOpen={(set) => setDetail({ kind: 'place', set })} />
          </div>

          <div className="shop-section">
            <h3>지금 뜨는 스티커</h3>
          </div>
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
            <PlaceTiles onOpen={(set) => setDetail({ kind: 'place', set })} />
          </div>
        </div>
      ) : (
        <div key={view} className="sticker-shop__scroll">
          <div className="shop-section">
            <h3>스티커 팩</h3>
            <span className="shop-tabs" role="tablist" aria-label="스티커 팩 보기">
              <button role="tab" aria-selected={mineTab === 'shown'} className={mineTab === 'shown' ? 'is-on' : ''} onClick={() => setMineTab('shown')}>
                내 팩
              </button>
              <button role="tab" aria-selected={mineTab === 'hidden'} className={mineTab === 'hidden' ? 'is-on' : ''} onClick={() => setMineTab('hidden')}>
                숨긴 팩
              </button>
            </span>
          </div>
          {mineTab === 'shown' ? (
            <MyPackList themes={shownMine} onHide={onHidden} onOrder={(names) => onOrder([...names, ...hiddenMine.map((t) => t.name)])} />
          ) : hiddenMine.length ? (
            <ul className="shop-mine shop-mine--packs">
              {hiddenMine.map((t) => (
                <li key={t.name}>
                  <div className="shop-mine__row">
                    <PackRowHead theme={t} open={hiddenOpen === t.name} onToggle={() => setHiddenOpen((o) => (o === t.name ? null : t.name))} />
                    <button className="shop-mine__hide" onClick={() => onHidden(t.name)}>
                      보이기
                    </button>
                  </div>
                  {hiddenOpen === t.name && <PackRowPacks theme={t} />}
                </li>
              ))}
            </ul>
          ) : (
            <p className="shop-mine__empty">숨긴 팩이 없어요.</p>
          )}
          <div className="shop-section">
            <h3>장소 스티커</h3>
          </div>
          <ul className="shop-mine">
            {PLACE_SETS.map((set) => (
              <li key={set.id}>
                <span className="shop-place__box shop-place__box--small">
                  <PlaceFace kind="cafe" />
                </span>
                <span className="shop-mine__text">
                  {set.name}
                  <small>{set.kinds.length}종</small>
                </span>
                <span className="shop-radio is-on" role="radio" aria-checked aria-label={`${set.name} 쓰는 중`} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <CopiedPill notice={notice} onDone={clearNotice} />
    </dialog>
  );
}

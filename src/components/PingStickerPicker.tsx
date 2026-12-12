import { Star } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { PlaceKind } from '../domain/placeKinds';
import { shownSections, stickerSections } from '../domain/stickerChoices';
import { loadStickerGroupPrefs } from '../services/placeStickerGroupRepository';
import FittedSticker from './FittedSticker';
import { loadStickerFavorites, saveStickerFavorites } from '../services/placeStickerFavoriteRepository';
import type { PlaceRef } from '../types/course';

interface PingStickerPickerProps {
  place: PlaceRef;
  /** The picked sticker; none yet when the place's own is in a hidden group. */
  kind: PlaceKind | null;
  onPick(kind: PlaceKind): void;
}

/** The chips' filter: every group, the starred stickers, or one group (by its label). */
type Filter = { all: true } | { fav: true } | { group: string };
const ALL: Filter = { all: true };
const FAV: Filter = { fav: true };
const same = (a: Filter, b: Filter) => ('group' in a && 'group' in b ? a.group === b.group : 'all' in a === 'all' in b && 'fav' in a === 'fav' in b);

/**
 * 스티커 선택's body: the place as it will look (its sticker, big, over its
 * name, with a star to keep it in 즐겨찾기), then the place stickers to pick
 * another. The chips filter the list — rounded squares like the sticker
 * tool's: ALL (to start with; every group, split by a line, no names), ★ (the starred
 * stickers, this phone only), then each group by its own sticker. Chips not
 * picked are greyed out with no tile; the picked one is in colour on a pale one.
 */
export default function PingStickerPicker({ place, kind, onPick }: PingStickerPickerProps) {
  // In the order set in 내 스티커함, without the groups hidden there.
  const sections = useMemo(() => {
    const prefs = loadStickerGroupPrefs();
    return shownSections(stickerSections(prefs.owned), prefs);
  }, []);
  const [filter, setFilter] = useState<Filter>(ALL);
  const [favorites, setFavorites] = useState(loadStickerFavorites);
  const starred = !!kind && favorites.includes(kind);
  const toggleStar = () => {
    if (!kind) return;
    const next = starred ? favorites.filter((k) => k !== kind) : [...favorites, kind];
    setFavorites(next);
    saveStickerFavorites(next);
  };
  const shown =
    'fav' in filter
      ? favorites.length
        ? [{ label: '즐겨찾기', cover: favorites[0], kinds: favorites }]
        : []
      : 'group' in filter
        ? sections.filter((s) => s.label === filter.group)
        : sections;
  const chip = (label: string, value: Filter, face: ReactNode) => {
    const on = same(filter, value);
    return (
      <button
        key={label}
        type="button"
        className={`ping-stickers__chip ${on ? 'is-on' : ''}`}
        aria-pressed={on}
        aria-label={label}
        title={label}
        onClick={() => setFilter(value)}
      >
        {face}
      </button>
    );
  };

  return (
    <div className="ping-stickers">
      <div className="ping-stickers__preview">
        <span className="ping-stickers__big">
          {kind ? (
            <>
              <FittedSticker kind={kind} />
              <button
                type="button"
                className={`ping-stickers__star ${starred ? 'is-on' : ''}`}
                aria-label={starred ? '즐겨찾기에서 빼기' : '즐겨찾기에 담기'}
                aria-pressed={starred}
                onClick={toggleStar}
              >
                {/* Thinner while it is only an outline; the filled star keeps the full line. */}
                <Star size={22} strokeWidth={starred ? 2.2 : 1.6} aria-hidden />
              </button>
            </>
          ) : (
            // Its own sticker's group is hidden: nothing picked until one is chosen below.
            <span className="ping-stickers__none" aria-label="스티커를 골라 주세요" />
          )}
        </span>
        <span className="ping-stickers__name">{place.name}</span>
      </div>
      <div className="ping-stickers__chips" data-swipe-keep role="group" aria-label="스티커 분류">
        {chip('전체', ALL, <span className="ping-stickers__all">ALL</span>)}
        {chip('즐겨찾기', FAV, <Star className="ping-stickers__fav" size={22} strokeWidth={1.6} aria-hidden />)}
        {sections.map((section) => chip(section.label, { group: section.label }, <FittedSticker kind={section.cover} />))}
      </div>
      {/* Keyed by the filter: a new filter starts at the top of its list. */}
      <div key={'group' in filter ? filter.group : 'fav' in filter ? '\u2605' : '*'} className="ping-stickers__grid" role="radiogroup" aria-label="장소 스티커">
        {'fav' in filter && !favorites.length && <p className="ping-stickers__empty">큰 스티커 오른쪽 위 별을 눌러 즐겨찾기에 담아 보세요.</p>}
        {shown.map((section) => (
          <section key={section.label} className="ping-stickers__section">
            <div className="ping-stickers__row">
              {section.kinds.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={k === kind}
                  aria-label={k}
                  className={`ping-stickers__opt ${k === kind ? 'is-on' : ''}`}
                  onClick={() => onPick(k)}
                >
                  <FittedSticker kind={k} />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

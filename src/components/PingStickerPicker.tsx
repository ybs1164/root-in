import { useMemo, useRef } from 'react';
import type { PlaceKind } from '../domain/placeKinds';
import { stickerSections } from '../domain/stickerChoices';
import type { PlaceRef } from '../types/course';
import PlaceSticker from './PlaceSticker';

interface PingStickerPickerProps {
  place: PlaceRef;
  kind: PlaceKind;
  onPick(kind: PlaceKind): void;
}

/**
 * 스티커 선택's body: the place as it will look (its sticker, big, over its
 * name), then every place sticker by group to pick another. The chips only
 * scroll the grid to their group (as the category icon picker), nothing is
 * filtered out.
 */
export default function PingStickerPicker({ place, kind, onPick }: PingStickerPickerProps) {
  const sections = useMemo(stickerSections, []);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const jump = (index: number) => {
    const grid = gridRef.current;
    const head = grid?.querySelector<HTMLElement>(`[data-section="${index}"]`);
    if (grid && head) grid.scrollTo({ top: head.offsetTop - grid.offsetTop, behavior: 'smooth' });
  };

  return (
    <div className="ping-stickers">
      <div className="ping-stickers__preview">
        <span className="ping-stickers__big">
          <PlaceSticker place={{ ...place, kind }} />
        </span>
        <span className="ping-stickers__name">{place.name}</span>
      </div>
      <div className="ping-stickers__chips" data-swipe-keep role="group" aria-label="스티커 묶음">
        {sections.map((section, index) => (
          <button key={section.label} type="button" className={`ping-stickers__chip ${section.kinds.includes(kind) ? 'is-on' : ''}`} onClick={() => jump(index)}>
            {section.label}
          </button>
        ))}
      </div>
      <div className="ping-stickers__grid" ref={gridRef} role="radiogroup" aria-label="장소 스티커">
        {sections.map((section, index) => (
          <section key={section.label} className="ping-stickers__section">
            <h4 className="ping-stickers__head" data-section={index}>
              {section.label}
            </h4>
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
                  <PlaceSticker place={{ ...place, kind: k }} />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

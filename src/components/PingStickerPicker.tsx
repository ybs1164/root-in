import { useMemo, useState, type CSSProperties } from 'react';
import { poiStickerUrl } from '../domain/poiAppearance';
import type { PlaceKind } from '../domain/placeKinds';
import { fitSticker, stickerSections } from '../domain/stickerChoices';
import type { PlaceRef } from '../types/course';

interface PingStickerPickerProps {
  place: PlaceRef;
  kind: PlaceKind;
  onPick(kind: PlaceKind): void;
}

/**
 * A sticker drawn whole in its square (`fitSticker`): never spilling into its
 * neighbours. The thin white cut line sits on the unscaled box, so it is the
 * same width whatever the sticker's own scale.
 */
function FittedSticker({ kind }: { kind: PlaceKind }) {
  const url = poiStickerUrl(kind);
  const fit = fitSticker(kind);
  return (
    <span className="ping-stickers__art" aria-hidden>
      {url && (
        <img
          src={url}
          alt=""
          draggable={false}
          decoding="async"
          style={{ '--fit-scale': fit.scale, '--fit-x': `${fit.x * 100}%`, '--fit-y': `${fit.y * 100}%` } as CSSProperties}
        />
      )}
    </span>
  );
}

/**
 * 스티커 선택's body: the place as it will look (its sticker, big, over its
 * name), then the place stickers to pick another. The chips (전체, then each
 * group's own sticker) filter the list: 전체 (to start with) shows every group
 * under its name, a group only its own.
 */
export default function PingStickerPicker({ place, kind, onPick }: PingStickerPickerProps) {
  const sections = useMemo(stickerSections, []);
  // null = 전체.
  const [only, setOnly] = useState<string | null>(null);
  const shown = only ? sections.filter((s) => s.label === only) : sections;
  const chip = (label: string, value: string | null, cover?: PlaceKind) => (
    <button
      key={label}
      type="button"
      className={`ping-stickers__chip ${cover ? 'ping-stickers__chip--icon' : ''} ${only === value ? 'is-on' : ''}`}
      aria-pressed={only === value}
      aria-label={label}
      title={label}
      onClick={() => setOnly(value)}
    >
      {cover ? <FittedSticker kind={cover} /> : label}
    </button>
  );

  return (
    <div className="ping-stickers">
      <div className="ping-stickers__preview">
        <span className="ping-stickers__big">
          <FittedSticker kind={kind} />
        </span>
        <span className="ping-stickers__name">{place.name}</span>
      </div>
      <div className="ping-stickers__chips" data-swipe-keep role="group" aria-label="스티커 분류">
        {chip('전체', null)}
        {sections.map((section) => chip(section.label, section.label, section.cover))}
      </div>
      {/* Keyed by the filter: a new filter starts at the top of its list. */}
      <div key={only ?? 'all'} className="ping-stickers__grid" role="radiogroup" aria-label="장소 스티커">
        {shown.map((section) => (
          <section key={section.label} className="ping-stickers__section">
            {!only && <h4 className="ping-stickers__head">{section.label}</h4>}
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

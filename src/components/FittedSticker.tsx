import type { CSSProperties } from 'react';
import { poiStickerUrl } from '../domain/poiAppearance';
import type { PlaceKind } from '../domain/placeKinds';
import { fitSticker } from '../domain/stickerChoices';

/**
 * A sticker drawn whole in its square (`fitSticker`): never spilling into its
 * neighbours. The thin white cut line sits on the unscaled box, so it is the
 * same width whatever the sticker's own scale.
 */
export default function FittedSticker({ kind }: { kind: PlaceKind }) {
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

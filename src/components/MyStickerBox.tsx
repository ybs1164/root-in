import { useMemo, useState } from 'react';
import StickerShop from './StickerShop';
import { loadPackOrder, savePackOrder } from '../services/stickerPackOrderRepository';
import { loadHiddenPacks, saveHiddenPacks } from '../services/stickerPackHiddenRepository';
import { loadAcquiredPacks, saveAcquiredPacks } from '../services/stickerPackOwnedRepository';
import { acquirePack, ownedThemes, toggleHidden } from '../domain/stickerShop';
import { orderPackGroups, packGroups, STICKER_SHEETS } from '../domain/stickerSheets';

/**
 * 내 스티커함 on its own, opened from 설정 → 스티커 설정: the shop's own page,
 * with the packs' order, hidden and got read from and saved to this phone the
 * same as the sticker tool does — so what I change here is what the tool shows.
 * Drawn inside 설정's modal dialog, so it sits in the same top layer, over it.
 * From We Now's 상점 button it opens on the shop's home instead (`startView`).
 */
export default function MyStickerBox({ onClose, startView = 'mine' }: { onClose: () => void; startView?: 'home' | 'mine' }) {
  const [order, setOrder] = useState(loadPackOrder);
  const [hidden, setHidden] = useState(loadHiddenPacks);
  const [acquired, setAcquired] = useState(loadAcquiredPacks);
  const allThemes = useMemo(() => ownedThemes(orderPackGroups(packGroups(STICKER_SHEETS), order), acquired), [order, acquired]);
  return (
    <StickerShop
      startView={startView}
      order={order}
      hidden={hidden}
      acquired={acquired}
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
      onClose={onClose}
    />
  );
}

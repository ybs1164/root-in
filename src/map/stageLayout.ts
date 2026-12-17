import { layOutMarks, type LayoutBox } from '../domain/markLayout';
import { NAME_DROP_PX, SORT_PX, stickerGridSize, type StageMark } from '../domain/stageMarks';

const CAPTION_H = 19;
const NAME_H = 17;
/** The app's narrow type at 12px: a Hangul syllable, or a Latin letter or digit. */
const textWidth = (text: string) => [...text].reduce((w, c) => w + (c.charCodeAt(0) < 0x250 ? 7 : 11.5), 0) + 2;
/** A sticker's usual tap target; a neighbour nearer than this narrows it to the sticker. */
const TAP_PX = 44;

/** 내 위치 (.map-me): its dot, and the label over it. */
const ME_DOT_PX = 20;
const ME_LABEL = { w: 48, top: 36 };

export interface StageMarkView {
  mark: StageMark;
  el: HTMLElement;
}

/**
 * Keeps the stickers on the map's steps off one another for the view it has
 * come to rest in: each steps aside by its CSS `translate` (the map places
 * markers by transform), loses its name, or waits for a closer zoom.
 * `me`: where I am, which they leave in sight.
 */
export function layOutStageMarks(views: readonly StageMarkView[], grow: number, project: (center: [number, number]) => { x: number; y: number }, me: [number, number] | null = null): void {
  const names: LayoutBox[] = [];
  const over: LayoutBox[] = [];
  if (me) {
    const { x, y } = project(me);
    over.push({ x0: x - ME_DOT_PX / 2, x1: x + ME_DOT_PX / 2, y0: y - ME_DOT_PX / 2, y1: y + ME_DOT_PX / 2 });
    over.push({ x0: x - ME_LABEL.w / 2, x1: x + ME_LABEL.w / 2, y0: y - ME_LABEL.top, y1: y - ME_DOT_PX / 2 });
  }
  const spots: (StageMarkView & { x: number; y: number; w: number; h: number })[] = [];
  for (const view of views) {
    const { x, y } = project(view.mark.center);
    if (view.mark.kind === 'name') {
      const w = textWidth(view.mark.label);
      names.push({ x0: x - w / 2, x1: x + w / 2, y0: y + NAME_DROP_PX - NAME_H / 2, y1: y + NAME_DROP_PX + NAME_H / 2 });
    } else spots.push({ ...view, x, y, ...stickerGridSize(view.mark.kinds?.length ?? 1, SORT_PX * grow) });
  }
  const placed = layOutMarks(
    spots.map(({ x, y, w, h, mark }) => ({ x, y, w, h, caption: mark.caption ? { w: textWidth(mark.caption), h: CAPTION_H } : undefined })),
    names,
    over,
  );
  spots.forEach((spot, i) => {
    const at = placed[i];
    const { el } = spot;
    el.classList.toggle('is-crowded-out', !at);
    el.classList.toggle('is-unnamed', !!at && !at.named);
    el.style.translate = at && (at.dx || at.dy) ? `${at.dx}px ${at.dy}px` : '';
    const tight = !!at && spots.some((other, j) => {
      const o = placed[j];
      return j !== i && !!o && Math.abs(other.x + o.dx - spot.x - at.dx) < Math.max(TAP_PX, (other.w + spot.w) / 2 + 8) &&
        Math.abs(other.y + o.dy - spot.y - at.dy) < TAP_PX;
    });
    el.classList.toggle('is-tight', tight);
  });
}

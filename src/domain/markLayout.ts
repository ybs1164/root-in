/**
 * My places' stickers on the main map, kept off one another on screen: each
 * stands on its place if there's room, else steps aside to the nearest room.
 */
export interface LayoutMark {
  /** Where its place is on screen. */
  x: number;
  y: number;
  /** Its stickers' box, centred on the place. */
  w: number;
  h: number;
  /** Its name, centred under the stickers. */
  caption?: { w: number; h: number };
}

export interface LayoutBox { x0: number; y0: number; x1: number; y1: number }

export interface Placed {
  dx: number;
  dy: number;
  /** Its name has room too. */
  named: boolean;
}

/** Room left between two marks. */
const GAP_PX = 3;
/** How far from its place a named mark may step (its name says which place it is)… */
export const REACH_PX = 110;
/** …and one with stickers only: further out it would read as another 시군구's. */
export const BARE_REACH_PX = 60;
/** …and only this far to clear what's merely in the way (an area's faint name). */
const AVOID_REACH_PX = 45;
const RING_PX = 9;

/** Steps to try, the place itself first, then rings further and further out. */
const STEPS: [number, number][] = [[0, 0]];
for (let r = RING_PX; r <= REACH_PX; r += RING_PX) {
  const n = Math.max(8, Math.round((2 * Math.PI * r) / 14));
  for (let k = 0; k < n; k++) {
    // From straight to the side, so two at one spot line up in a row.
    const a = (k % 2 ? -1 : 1) * Math.ceil(k / 2) * ((2 * Math.PI) / n);
    STEPS.push([Math.round(r * Math.cos(a)), Math.round(r * Math.sin(a))]);
  }
}

const hit = (a: LayoutBox, b: LayoutBox) =>
  a.x0 < b.x1 + GAP_PX && a.x1 + GAP_PX > b.x0 && a.y0 < b.y1 + GAP_PX && a.y1 + GAP_PX > b.y0;

/**
 * Where each mark goes, the first ones choosing first. One with no room for its
 * name goes without it; one with no room at all is null (not drawn: zoom in).
 * `avoid`: what's already on the map under them (area names), kept clear when
 * that takes only a small step. `over`: what's drawn over them (내 위치), kept
 * clear as far as a mark may step.
 */
export function layOutMarks(marks: readonly LayoutMark[], avoid: readonly LayoutBox[] = [], over: readonly LayoutBox[] = []): (Placed | null)[] {
  const taken: LayoutBox[] = [];
  return marks.map((m) => {
    const half = { w: Math.max(m.w, m.caption?.w ?? 0) / 2, h: m.h / 2 + (m.caption?.h ?? 0) };
    const reach = { x0: m.x - half.w - REACH_PX, x1: m.x + half.w + REACH_PX, y0: m.y - half.h - REACH_PX, y1: m.y + half.h + REACH_PX };
    const near = taken.filter((b) => hit(b, reach));
    const names = avoid.filter((b) => hit(b, reach));
    const boxesAt = (dx: number, dy: number, named: boolean): LayoutBox[] => {
      const [x, y] = [m.x + dx, m.y + dy];
      const own = [{ x0: x - m.w / 2, x1: x + m.w / 2, y0: y - m.h / 2, y1: y + m.h / 2 }];
      if (named && m.caption) own.push({ x0: x - m.caption.w / 2, x1: x + m.caption.w / 2, y0: own[0].y1, y1: own[0].y1 + m.caption.h });
      return own;
    };
    const hidden = [...near, ...over.filter((b) => hit(b, reach))];
    const far = m.caption ? REACH_PX : BARE_REACH_PX;
    const tries: { named: boolean; blocked: LayoutBox[]; reach: number }[] = [
      ...(names.length ? [{ named: true, blocked: [...hidden, ...names], reach: AVOID_REACH_PX }] : []),
      { named: true, blocked: hidden, reach: far },
      { named: true, blocked: near, reach: far },
      ...(m.caption ? [{ named: false, blocked: near, reach: far }] : []),
    ];
    for (const { named, blocked, reach: most } of tries) {
      for (const [dx, dy] of STEPS) {
        if (Math.hypot(dx, dy) > most + 1) break;
        const own = boxesAt(dx, dy, named);
        if (own.some((a) => blocked.some((b) => hit(a, b)))) continue;
        taken.push(...own);
        return { dx, dy, named: named && !!m.caption };
      }
    }
    return null;
  });
}

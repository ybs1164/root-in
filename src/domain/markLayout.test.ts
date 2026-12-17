import { describe, expect, it } from 'vitest';
import { layOutMarks, type LayoutMark } from './markLayout';

const mark = (x: number, y: number, caption = true): LayoutMark => ({ x, y, w: 22, h: 22, ...(caption ? { caption: { w: 50, h: 15 } } : {}) });
const boxes = (marks: LayoutMark[]) => {
  const placed = layOutMarks(marks);
  return marks.flatMap((m, i) => {
    const p = placed[i];
    if (!p) return [];
    const [x, y] = [m.x + p.dx, m.y + p.dy];
    return [[i, x - m.w / 2, y - m.h / 2, x + m.w / 2, y + m.h / 2], ...(p.named ? [[i, x - 25, y + m.h / 2, x + 25, y + m.h / 2 + 15]] : [])];
  });
};

describe('layOutMarks', () => {
  it('leaves marks with room where they are', () => {
    expect(layOutMarks([mark(0, 0), mark(200, 0)])).toEqual([{ dx: 0, dy: 0, named: true }, { dx: 0, dy: 0, named: true }]);
  });

  it('never lays one over another, stickers or names', () => {
    const all = boxes(Array.from({ length: 30 }, (_, i) => mark((i % 5) * 4, (i % 7) * 3)));
    for (const a of all) for (const b of all) {
      if (a[0] === b[0]) continue;
      expect(a[1] < b[3] && a[3] > b[1] && a[2] < b[4] && a[4] > b[2]).toBe(false);
    }
  });

  it('steps aside as little as it needs, to the side first', () => {
    const [first, second] = layOutMarks([mark(0, 0, false), mark(0, 0, false)]);
    expect(first).toMatchObject({ dx: 0, dy: 0 });
    expect(second).toMatchObject({ dx: 27, dy: 0 });
  });

  it('gives up the name, then the mark, when there is no room', () => {
    const placed = layOutMarks(Array.from({ length: 200 }, () => mark(0, 0)));
    expect(placed.some((p) => p && !p.named)).toBe(true);
    expect(placed.some((p) => p === null)).toBe(true);
  });

  it('comes out from under what is drawn over it, however crowded', () => {
    const me = { x0: -24, x1: 24, y0: -36, y1: 10 };
    for (const p of layOutMarks(Array.from({ length: 6 }, () => mark(0, 0)), [], [me])) {
      expect(p && p.dx - 25 < me.x1 && p.dx + 25 > me.x0 && p.dy - 11 < me.y1 && p.dy + 26 > me.y0).toBe(false);
    }
  });

  it('keeps off the area names while it can', () => {
    const [p] = layOutMarks([mark(0, 0)], [{ x0: -15, x1: 15, y0: -8, y1: 8 }]);
    expect(p).not.toMatchObject({ dx: 0, dy: 0 });
  });
});

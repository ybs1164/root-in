import { describe, expect, it } from 'vitest';
import { decorPieces, withDecorOrder, nextDecorOrder, bringDecorToFront, BASE_COLORS, EMPTY_HISTORY, recordChange, redoDecor, undoDecor, type DayDecor, type Stroke, STICKER_MAX, stickerGesture, clamp01, extendStroke, hexToHsv, hsvToHex, inkCss, isBlankText, cleanTextStyle, dropOutcome, textWeight, TEXT_MIN, TEXT_MAX, isThemeId, normalizeHex, PEN_TOOLS, STICKERS, THEMES, PATTERNS } from './decor';

describe('day decorations', () => {
  it('stacks different decoration kinds by creation order and raises selected pieces', () => {
    const decor: DayDecor = {
      stickers: [{ id: 's', stickerId: 'heart', x: .5, y: .5, size: .26, order: 0 }],
      texts: [{ id: 't', text: 'hello', x: .5, y: .5, size: .07, font: 'sans', color: 'accent', align: 'center', order: 1 }],
      strokes: [{ tool: 'pen', color: 'accent', width: 'thin', points: [[.5, .5]], order: 2 }],
    };
    expect(decorPieces(decor).map(p => p.kind)).toEqual(['sticker', 'text', 'stroke']);
    const raised = bringDecorToFront(decor, 'sticker', 's');
    expect(decorPieces(raised).map(p => p.kind)).toEqual(['text', 'stroke', 'sticker']);
    const edited = bringDecorToFront(raised, 'text', 't');
    expect(decorPieces(edited).map(p => p.kind)).toEqual(['stroke', 'sticker', 'text']);
    expect(edited.stickers[0].x).toBe(.5);
    const undone = undoDecor(recordChange(EMPTY_HISTORY, decor), raised)!;
    expect(decorPieces(undone.decor).map(p => p.kind)).toEqual(['sticker', 'text', 'stroke']);
    expect(decorPieces(redoDecor(undone.history, undone.decor)!.decor).map(p => p.kind)).toEqual(['text', 'stroke', 'sticker']);
  });

  it('hands back the same decor when the pressed piece is already alone on top', () => {
    const decor: DayDecor = {
      stickers: [{ id: 's', stickerId: 'heart', x: .5, y: .5, size: .26, order: 0 }],
      texts: [{ id: 't', text: 'hi', x: .5, y: .5, size: .07, font: 'sans', color: 'accent', align: 'center', order: 1 }],
      strokes: [],
    };
    expect(bringDecorToFront(decor, 'text', 't')).toBe(decor);
    expect(bringDecorToFront(decor, 'sticker', 's')).not.toBe(decor);
    const tied: DayDecor = { ...decor, stickers: [{ ...decor.stickers[0], order: 1 }] };
    expect(bringDecorToFront(tied, 'text', 't')).not.toBe(tied);
  });

  it('keeps old artwork stacked as before, then places new ink above its text', () => {
    const legacy: DayDecor = {
      strokes: [{ tool: 'pen', color: 'accent', width: 'thin', points: [[.5, .5]] }],
      stickers: [{ id: 's', stickerId: 'heart', x: .5, y: .5, size: .26 }],
      texts: [{ id: 't', text: 'old', x: .5, y: .5, size: .07, font: 'sans', color: 'accent', align: 'center' }],
    };
    const ordered = withDecorOrder(legacy);
    const newInk: Stroke = { tool: 'pen', color: 'accent', width: 'thin', points: [[.5, .5]], order: nextDecorOrder(ordered) };
    expect(decorPieces({ ...ordered, strokes: [...ordered.strokes, newInk] }).map(p => p.kind)).toEqual(['stroke', 'sticker', 'text', 'stroke']);
    expect(legacy.strokes[0].order).toBeUndefined();
  });

  it('keeps stroke points inside the box and skips tiny moves', () => {
    let pts = extendStroke([], 0.5, 0.5);
    pts = extendStroke(pts, 0.501, 0.5); // too close: dropped
    expect(pts).toEqual([[0.5, 0.5]]);
    pts = extendStroke(pts, 1.4, -0.2); // off the box: clamped
    expect(pts).toEqual([
      [0.5, 0.5],
      [1, 0],
    ]);
    expect(clamp01(-3)).toBe(0);
  });

  it('offers stickers, pen colours and themes, and knows theme ids', () => {
    expect(STICKERS.length).toBeGreaterThan(10);
    expect(PEN_TOOLS.map((t) => t.tool)).toEqual(['pen', 'crayon', 'highlighter', 'neon', 'eraser']);
    expect(BASE_COLORS.map((c) => c.label)).toEqual(['검정', '흰색', '테마 색']);
    expect(THEMES.map((t) => t.label)).toEqual(['말차', '바나나', '초코', '딸기', '하늘', '민트', '커스터드', '노랑', '러블리', '러브', '라벤더', '귤', '오션', '미드나잇', '플럼', '와인', '코코아', '세이지', 'Y2K', '모노']);
    expect(PATTERNS.map((p) => p.label)).toEqual(['없음', '노트', '모눈', '사선', '물결', '체크무늬', '체크보드', '밤하늘', '도트', '물방울', '구름', '빗방울', '하트', '별', '눈', '꽃']);
    expect(isThemeId('mint')).toBe(true);
    // 밤 is gone: a day stored in it reads as the default.
    expect(isThemeId('night')).toBe(false);
    expect(isThemeId('forest')).toBe(false);
  });

  it('ink colours: tokens become CSS variables, palette picks stay as they are', () => {
    expect(inkCss('accent')).toBe('var(--accent)');
    expect(inkCss('#12ab9f')).toBe('#12ab9f');
  });

  it('reads colour codes the way people type them', () => {
    expect(normalizeHex('#FF8800')).toBe('#ff8800');
    expect(normalizeHex(' 3aa0ff ')).toBe('#3aa0ff');
    expect(normalizeHex('#f80')).toBe('#ff8800');
    expect(normalizeHex('#ff88')).toBeNull();
    expect(normalizeHex('red')).toBeNull();
  });

  it('converts between the colour wheel (HSV) and colour codes', () => {
    expect(hsvToHex(0, 1, 1)).toBe('#ff0000');
    expect(hsvToHex(120, 1, 1)).toBe('#00ff00');
    expect(hsvToHex(240, 1, 1)).toBe('#0000ff');
    expect(hsvToHex(200, 0, 1)).toBe('#ffffff'); // the wheel's centre
    expect(hsvToHex(200, 1, 0)).toBe('#000000'); // brightness all the way down
    const { h, s, v } = hexToHsv('#3aa0ff');
    expect(hsvToHex(h, s, v)).toBe('#3aa0ff');
  });

  it('moves, scales and turns a sticker under the fingers', () => {
    const base = { x: 0.5, y: 0.5, size: 0.1, rotate: 0 };
    // One finger: moves by box fractions.
    expect(stickerGesture(base, [{ x: 0, y: 0 }], [{ x: 30, y: -30 }], 300)).toMatchObject({ x: 0.6, y: 0.4, size: 0.1 });
    // Two fingers spreading to twice apart and turning a quarter clockwise.
    const out = stickerGesture(base, [{ x: 100, y: 100 }, { x: 200, y: 100 }], [{ x: 150, y: 0 }, { x: 150, y: 200 }], 300);
    expect(out.size).toBeCloseTo(0.2);
    expect(out.rotate).toBeCloseTo(90);
    expect(out.x).toBeCloseTo(0.5);
    expect(out.y).toBeCloseTo(0.5);
    // Spreading a lot stops at the biggest size.
    expect(stickerGesture(base, [{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 0 }, { x: 1000, y: 0 }], 300).size).toBe(STICKER_MAX);
  });

  it('undo and redo step through changes; a new change forgets what was undone', () => {
    const line = (x: number): Stroke => ({ tool: 'pen', color: 'accent', width: 'thin', points: [[x, x]] });
    const a: DayDecor = { stickers: [], strokes: [line(0.1)], theme: 'mint' };
    const b: DayDecor = { ...a, strokes: [...a.strokes, line(0.2)] };
    let h = recordChange(EMPTY_HISTORY, a);
    const undone = undoDecor(h, b)!;
    expect(undone.decor).toEqual(a);
    const redone = redoDecor(undone.history, undone.decor)!;
    expect(redone.decor).toEqual(b);
    // Undo, then draw something else: redo has nothing left.
    h = recordChange(undone.history, undone.decor);
    expect(h.future).toEqual([]);
    expect(redoDecor(h, a)).toBeNull();
    // Clearing all is a change too, and undo brings it back (theme untouched).
    const cleared = { ...b, strokes: [], stickers: [] };
    expect(undoDecor(recordChange(EMPTY_HISTORY, b), cleared)!.decor).toEqual(b);
    // Nothing remembered (after a reload): undo still takes back the last stroke.
    expect(undoDecor(EMPTY_HISTORY, b)!.decor.strokes).toEqual(a.strokes);
    expect(undoDecor(EMPTY_HISTORY, { stickers: [], strokes: [] })).toBeNull();
  });

  it('a text box with nothing but spaces, tabs or line breaks counts as blank', () => {
    for (const t of ['', ' ', '   ', '\n', '\n\n', '\t', ' \t\n ', '\u3000', '\u200b']) expect(isBlankText(t)).toBe(true);
    for (const t of ['a', ' 가 ', '\n.\n', '❤️']) expect(isBlankText(t)).toBe(false);
  });

  it('stores only the text effects that are on', () => {
    expect(cleanTextStyle({ font: 'serif', color: 'accent', align: 'right', bold: true, italic: false })).toEqual({
      font: 'serif', color: 'accent', align: 'right', bold: true,
    });
  });

  it('a pinched text box stays within its own size limits', () => {
    const base = { x: 0.5, y: 0.5, size: 0.1, rotate: 0 };
    const from = [{ x: 100, y: 100 }, { x: 200, y: 100 }];
    const limits = { min: TEXT_MIN, max: TEXT_MAX };
    expect(stickerGesture(base, from, [{ x: 0, y: 100 }, { x: 1000, y: 100 }], 300, limits).size).toBe(TEXT_MAX);
    expect(stickerGesture(base, from, [{ x: 149, y: 100 }, { x: 151, y: 100 }], 300, limits).size).toBe(TEXT_MIN);
  });

  it('undo brings back text boxes too', () => {
    const before: DayDecor = { stickers: [], strokes: [], texts: [] };
    const after: DayDecor = { ...before, texts: [{ id: 't', text: '안녕', x: 0.5, y: 0.5, size: 0.07, font: 'sans', color: 'ink-black', align: 'center' }] };
    const h = recordChange(EMPTY_HISTORY, before);
    expect(undoDecor(h, after)!.decor.texts).toEqual([]);
    // From a day saved before texts existed: undo clears the new box.
    expect(undoDecor(recordChange(EMPTY_HISTORY, { stickers: [], strokes: [] }), after)!.decor.texts).toBeUndefined();
  });

  it('a free drag can take a piece off the box, but not miles away', () => {
    const base = { x: 0.9, y: 0.5, size: 0.1, rotate: 0 };
    const limits = { min: 0.05, max: 0.6, free: true };
    expect(stickerGesture(base, [{ x: 0, y: 0 }], [{ x: 60, y: 0 }], 300, limits).x).toBeCloseTo(1.1);
    expect(stickerGesture(base, [{ x: 0, y: 0 }], [{ x: 9000, y: -9000 }], 300, limits)).toMatchObject({ x: 2, y: -1 });
    // Not free (as before): kept on the box.
    expect(stickerGesture(base, [{ x: 0, y: 0 }], [{ x: 60, y: 0 }], 300).x).toBe(1);
    // A box that isn't square: up and down goes by its height, so the sticker stays under the finger.
    const down = stickerGesture({ ...base, y: 0.2 }, [{ x: 0, y: 0 }], [{ x: 0, y: 30 }], 300, undefined, 100);
    expect(down.y).toBeCloseTo(0.5);
  });

  it('a drop on the trash (under the box) deletes; otherwise it says on or off the box', () => {
    const box = { left: 0, top: 0, right: 300, bottom: 300 };
    const trash = { left: 124, top: 318, right: 176, bottom: 370 };
    expect(dropOutcome({ x: 150, y: 340 }, box, trash)).toBe('trash');
    expect(dropOutcome({ x: 150, y: 380 }, box, trash)).toBe('trash'); // just off it, finger-sized
    expect(dropOutcome({ x: 150, y: 450 }, box, trash)).toBe('outside');
    expect(dropOutcome({ x: -5, y: 100 }, box, trash)).toBe('outside');
    expect(dropOutcome({ x: 100, y: 100 }, box, trash)).toBe('inside');
    expect(dropOutcome({ x: 100, y: 100 }, box, null)).toBe('inside');
  });

  it('Heavy is thick to begin with and bolder still when bold, with real weights (not a faked bold)', () => {
    expect(textWeight({ font: 'heavy' })).toBe(800);
    expect(textWeight({ font: 'heavy', bold: true })).toBe(900);
    expect(textWeight({ font: 'sans' })).toBe(400);
    expect(textWeight({ font: 'serif', bold: true })).toBe(700);
  });
});

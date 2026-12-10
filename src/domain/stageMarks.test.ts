import { describe, expect, it } from 'vitest';
import { stageGrow } from './stageMarks';

describe('stageGrow', () => {
  it('scales B stickers by how far the map zoomed from their layout', () => {
    expect(stageGrow(100, 100)).toBe(1);
    expect(stageGrow(100, 25)).toBeCloseTo(4 ** 0.3);
    expect(stageGrow(100, 200)).toBeCloseTo(0.5 ** 0.3);
  });

  it('stays within bounds and survives bad input', () => {
    expect(stageGrow(100, 1)).toBe(1.8);
    expect(stageGrow(100, 10_000)).toBe(0.7);
    expect(stageGrow(0, 10)).toBe(1);
    expect(stageGrow(100, Number.NaN)).toBe(1);
  });
});

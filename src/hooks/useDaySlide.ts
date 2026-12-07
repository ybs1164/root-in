import { useLayoutEffect, useRef, type RefObject } from 'react';

const SLIDE_MS = 260;
const SLIDE_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'; // --slide-ease

interface DaySlide {
  /** What slides (default: the root itself). */
  targets?: (root: HTMLElement) => Iterable<Element>;
  /** How far it comes from, as a share of the screen's width. */
  distance?: number;
  /**
   * Fades in as it comes. Off for something that fills the screen (the
   * atlas ground): fading it from nothing showed the page behind, white, for
   * the first frames of every day.
   */
  fade?: boolean;
}

/**
 * Pages a day in, as the calendar and the routes page theirs: when `day`
 * changes the targets come in from the side of the arrow that was tapped (a
 * later day from the right, an earlier one from the left). It animates
 * `translate`, not `transform`, so an element whose transform is its own
 * (the atlas ground, moved and zoomed by hand) keeps it.
 */
export function useDaySlide(day: string, root: RefObject<HTMLElement | null>, { targets = (el) => [el], distance = 0.36, fade = true }: DaySlide = {}) {
  const last = useRef(day);
  const pick = useRef(targets);
  pick.current = targets;
  useLayoutEffect(() => {
    const before = last.current;
    last.current = day;
    const el = root.current;
    if (before === day || !el || typeof el.animate !== 'function') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    // A share of the screen's width, the same for every target whatever its own size.
    const from = `${Math.round((day > before ? 1 : -1) * distance * window.innerWidth)}px`;
    const start: Keyframe = fade ? { translate: `${from} 0`, opacity: 0 } : { translate: `${from} 0` };
    const end: Keyframe = fade ? { translate: '0 0', opacity: 1 } : { translate: '0 0' };
    for (const target of pick.current(el)) target.animate([start, end], { duration: SLIDE_MS, easing: SLIDE_EASE });
  }, [day, root, distance, fade]);
}

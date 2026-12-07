import { useLayoutEffect, useRef, type RefObject } from 'react';

const SLIDE_MS = 260;
const SLIDE_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'; // --slide-ease

/**
 * Pages a day in, as the calendar and the routes page theirs: when `day`
 * changes the elements `targets` returns come in from the side of the arrow
 * that was tapped (a later day from the right, an earlier one from the left).
 * It animates `translate`, not `transform`, so an element whose transform is
 * its own (the atlas ground, moved and zoomed by hand) keeps it.
 */
export function useDaySlide(day: string, root: RefObject<HTMLElement | null>, targets: (root: HTMLElement) => Iterable<Element> = (el) => [el], distance = 0.36) {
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
    for (const target of pick.current(el)) {
      target.animate([{ translate: `${from} 0`, opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: SLIDE_MS, easing: SLIDE_EASE });
    }
  }, [day, root, distance]);
}

import { useState } from 'react';

/**
 * `value`, except while `hold` is on: then the last value seen with it off.
 * For a screen that should keep what it shows while the next thing is read,
 * rather than go blank in between.
 */
export function useHeld<T>(value: T, hold: boolean): T {
  const [kept, setKept] = useState(value);
  // Storing what was shown during render (React's "previous props" pattern): no blank frame between.
  if (!hold && kept !== value) setKept(value);
  return hold ? kept : value;
}

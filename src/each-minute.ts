/** Keeps an age on the page true as time passes, for a component that works one out as it is drawn. */

import { useEffect, useState } from 'preact/hooks';

const MINUTE = 60_000;

/**
 * Draws the calling component again each minute while the page is in view, and at once as it comes back into view, a
 * page out of view having its timers held back.
 */
export function useEachMinute() {
  const [, setDraws] = useState(0);

  useEffect(() => {
    const redraw = () => {
      if (!document.hidden) {
        setDraws((count) => count + 1);
      }
    };

    const timer = setInterval(redraw, MINUTE);

    document.addEventListener('visibilitychange', redraw);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', redraw);
    };
  }, []);
}

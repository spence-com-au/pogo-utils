/** A picture from another site that may not arrive, for whatever draws an `<img>` of one. */

import { useEffect, useState } from 'preact/hooks';

/**
 * Whether the picture at `src` failed to load, told by the `onError` this gives the `<img>`. It is asked for once more
 * each time the browser is back online, by an `<img>` that has `asked` for its `key`: a new one, since a browser leaves
 * an `<img>` that failed as it is. One the other site does not have fails again, and waits for the next time as well.
 *
 * What failed is remembered as the URL rather than as a boolean, because a fresh `src` deserves a fresh chance to load
 * and a flag would deny it one. A failure that resolves late calls back into a live component whichever way the two
 * race, so only comparing against the `src` in hand can tell a stale one from this one's.
 */
export function usePicture(src: string) {
  const [failed, setFailed] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);
  const missing = failed === src;

  useEffect(() => {
    if (!missing) {
      return;
    }

    const ask = () => {
      setFailed(null);
      setAsked((times) => times + 1);
    };

    addEventListener('online', ask);

    return () => removeEventListener('online', ask);
  }, [missing]);

  return { missing, asked, onError: () => setFailed(src) };
}

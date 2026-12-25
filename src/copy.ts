/**
 * What the pages' *Copy* buttons share, so the Search page's and the calendar dialog's say how it went the same way,
 * and the Search page's *Save* with them.
 */

import { useEffect, useRef, useState } from 'preact/hooks';

import { copyHint } from './platform.js';

/** A button's label, which goes back to `rest` a moment after it is set to say how a press went. */
export function useBrieflySaid(rest: string) {
  const [label, setLabel] = useState(rest);

  useEffect(() => {
    if (label === rest) {
      return;
    }

    const restore = setTimeout(() => setLabel(rest), 1400);

    return () => clearTimeout(restore);
  }, [label]);

  return [label, setLabel] as const;
}

/**
 * The *Copy* button: its label, which says how the copy went for a moment, and the copy itself.
 *
 * Where the clipboard refuses, the text of `ref` is selected and the label says how to copy it, so `ref` has to hold
 * `text` itself.
 */
export function useCopy(text: string) {
  const [label, setLabel] = useBrieflySaid('Copy');
  const ref = useRef<HTMLElement>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setLabel('Copied');
    } catch {
      const node = ref.current;

      if (node !== null) {
        const range = document.createRange();
        range.selectNodeContents(node);

        const selection = getSelection();

        selection?.removeAllRanges();
        selection?.addRange(range);
      }

      setLabel(copyHint(navigator));
    }
  }

  return { label, ref, copy };
}

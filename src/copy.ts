/**
 * What the pages' *Copy* buttons share, so the Search page's and the calendar dialog's say how it went the same way.
 */

import { useEffect, useRef, useState } from 'preact/hooks';

import { copyHint } from './platform.js';

/**
 * The *Copy* button: its label, which says how the copy went for a moment, and the copy itself.
 *
 * Where the clipboard refuses, the text of `ref` is selected and the label says how to copy it, so `ref` has to hold
 * `text` itself.
 */
export function useCopy(text: string) {
  const [label, setLabel] = useState('Copy');
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (label === 'Copy') {
      return;
    }

    const restore = setTimeout(() => setLabel('Copy'), 1400);

    return () => clearTimeout(restore);
  }, [label]);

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

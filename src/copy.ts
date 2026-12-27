/**
 * What the pages' *Copy* buttons share, so the Search page's and the calendar dialog's say how it went the same way,
 * and the Search page's *Save* and *Save picture* with them.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { copyText } from './dom.js';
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
 * Where nothing could be copied, `refused` is set for as long as `text` stays as it is, and the reader is left to copy
 * by hand what `ref` is on, which is selected: `text` where the page shows it anyway, or a text box drawn for it.
 */
export function useCopy<Shown extends HTMLElement>(text: string) {
  const [label, setLabel] = useBrieflySaid('Copy');
  const [refusal, setRefusal] = useState<{ text: string } | null>(null);
  const ref = useRef<Shown>(null);

  useLayoutEffect(() => {
    const node = ref.current;

    if (refusal === null || node === null) {
      return;
    }

    if (node instanceof HTMLTextAreaElement) {
      // Focused first, since a text box shows its selection and copies it only while focused, and scrolled back after,
      // since selecting a long text scrolls to its end.
      node.focus();
      node.setSelectionRange(0, node.value.length);
      node.scrollTop = 0;
    } else {
      getSelection()?.selectAllChildren(node);
    }
  }, [refusal]);

  async function copy() {
    const copied = await copyText(text);

    setRefusal(copied ? null : { text });
    setLabel(copied ? 'Copied' : copyHint(navigator));
  }

  return { label, refused: refusal?.text === text, ref, copy };
}

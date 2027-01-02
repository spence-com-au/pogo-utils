/**
 * What the pages' *Copy* buttons share, so that each says how it went the same way, and the Search page's *Save* and
 * *Save picture* with them. One that worked wears `worked` meanwhile, which `chrome.css` draws.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { copyText } from './dom.js';
import { copyHint } from './platform.js';

/** A button's label, `first` as it is drawn, which goes back to `rest` a moment after it says how a press went. */
export function useBrieflySaid(rest: string, first = rest) {
  const [label, setLabel] = useState(first);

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
 * The *Copy* button: its label, which says how the copy went for a moment, `copied` while that is that it worked, and
 * the copy itself.
 *
 * Where nothing could be copied, `refused` is set for as long as `text` stays as it is, and the reader is left to copy
 * by hand what `ref` is on, which is selected: `text` where the page shows it anyway, or a text box drawn for it.
 *
 * `already` is how it went where `text` was copied as it was worked out, so that a button drawn for it after says so.
 */
export function useCopy<Shown extends HTMLElement>(text: string, already?: boolean) {
  const said = (copied: boolean) => (copied ? 'Copied' : copyHint(navigator));
  const [label, setLabel] = useBrieflySaid('Copy', already === undefined ? 'Copy' : said(already));
  const [refusal, setRefusal] = useState<{ text: string } | null>(already === false ? { text } : null);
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

  async function copy(): Promise<boolean> {
    const copied = await copyText(text);

    setRefusal(copied ? null : { text });
    setLabel(said(copied));

    return copied;
  }

  return { label, copied: label === 'Copied', refused: refusal?.text === text, ref, copy };
}

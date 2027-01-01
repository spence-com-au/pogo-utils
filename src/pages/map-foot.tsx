/** What is kept at the foot of the map: the message there, with its Undo, and Show all. */

import type { RefObject } from 'preact';
import { useState } from 'preact/hooks';

import { keepFocus, useUndoExpiry } from '../focus.js';
import { passOverSecond } from '../press.js';
import type { Row } from './map-entries.js';

/**
 * The message at the foot of the map, and whether it stays longer, as one nothing else on the page explains does. One
 * about an entry just hidden has that entry as `undo`, for the button beside it that puts the entry back.
 */
interface Toast {
  text: string;
  longer: boolean;
  undo: Row | null;
}

/** The message, until its time is up, and what puts another in its place. */
export function useToast() {
  const [toast, setToast] = useState<Toast | null>(null);

  const say = (text: string, longer = false, undo: Row | null = null) => setToast({ text, longer, undo });
  const warn = (text: string) => say(text, true);
  const sayCopied = (ok: boolean, what: string) => (ok ? say(`Copied ${what} to clipboard`) : warn('Copy failed'));

  useUndoExpiry(toast, toast && (toast.longer ? 5000 : 1800), () => setToast(null));

  return { toast, say, warn, sayCopied };
}

export function Foot({
  footRef,
  toast,
  hide,
  showAll,
}: {
  footRef: RefObject<HTMLDivElement | null>;
  toast: Toast | null;

  /** Puts an entry just hidden back. */
  hide: (row: Row) => void;

  /** Left out where there is no entry to show. */
  showAll: (() => void) | null;
}) {
  const justHidden = toast?.undo;

  return (
    <div class="foot" ref={footRef}>
      <div id="toast" role="status" class={toast === null ? undefined : 'show'}>
        {toast?.text}

        {justHidden && (
          <button
            type="button"
            class="undo"
            aria-label={`Undo hiding “${justHidden.title}”`}
            onClick={(event) => {
              // The button goes, and the map is behind it.
              passOverSecond(event);

              keepFocus(`#sidebar input[type="search"], [data-entry="${justHidden.id}"]`, '.eye');
              hide(justHidden);
            }}
          >
            Undo
          </button>
        )}
      </div>

      {showAll && (
        <button type="button" class="show-all" onClick={showAll}>
          Show all
        </button>
      )}
    </div>
  );
}

/** The message at the foot of the map, and the **Undo** beside one about an entry just hidden. */

import { useState } from 'preact/hooks';

import { keepFocus, useUndoExpiry } from '../focus.js';
import { passOverSecond } from '../press.js';
import type { Row } from './map-entries.js';

/** What the message says, which goes by itself after a while, and the three ways to say something. */
export function useToasts() {
  /**
   * The message at the foot of the map, and whether it stays longer, as one nothing else on the page explains does. One
   * about an entry just hidden has that entry as `undo`, for the button beside it that puts the entry back.
   */
  const [toast, setToast] = useState<{ text: string; longer: boolean; undo: Row | null } | null>(null);

  const say = (text: string, longer = false, undo: Row | null = null) => setToast({ text, longer, undo });
  const warn = (text: string) => say(text, true);
  const sayCopied = (ok: boolean, what: string) => (ok ? say(`Copied ${what} to clipboard`) : warn('Copy failed'));

  useUndoExpiry(toast, toast && (toast.longer ? 5000 : 1800), () => setToast(null));

  return { toast, say, warn, sayCopied };
}

export type Toasts = ReturnType<typeof useToasts>;

/** What puts back the entry just hidden, as `hide` does when given the same row. The list has one as well. */
export function UndoButton({ justHidden, hide }: { justHidden: Row; hide: (row: Row) => void }) {
  return (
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
  );
}

export function Toast({ toast, hide }: Pick<Toasts, 'toast'> & { hide: (row: Row) => void }) {
  return (
    <div id="toast" role="status" class={toast === null ? undefined : 'show'}>
      {toast?.text}

      {toast?.undo && <UndoButton justHidden={toast.undo} hide={hide} />}
    </div>
  );
}

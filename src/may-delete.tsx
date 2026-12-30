/** The line that tells a reader their browser may delete what the site saved, wherever they save it. */

import { currentlyDeletesUnused } from './platform.js';

/** `what` may go, and `button` is the one that keeps a copy of it, for a reader whose browser deletes at all. */
export function MayDelete({ what, button, class: style }: { what: string; button: string; class: string }) {
  return currentlyDeletesUnused() ? (
    <p class={style}>
      This browser may delete {what} if you stay away for a while. {button} keeps a copy.
    </p>
  ) : null;
}

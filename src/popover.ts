/**
 * What the top bar's menus share: a click anywhere outside one, focus moving out of it, or Escape closes it, the
 * way any menu closes. One hook rather than a copy in each, so the notifications list, the settings panel and the
 * phone panel cannot come to close differently.
 *
 * Focus as well as the pointer, because the panels hang from the same corner of the bar. A pointer opening one
 * presses down outside the other first, which closes it; a keyboard press on a button fires its click with no
 * `pointerdown` at all, so without this, tabbing from the open bell to the gear and pressing Enter stacked both.
 *
 * With a finger the layer behind a panel closes it, and keeps the press from what is under it.
 *
 * And what the modal dialogs share, which the browser closes on Escape: a click on the backdrop closes one.
 */

import type { RefObject, TargetedMouseEvent } from 'preact';
import { useEffect } from 'preact/hooks';

/**
 * Close the menu under `root` on a pointer down or focus outside it, or on Escape, for as long as it is open. Escape
 * puts the focus on the menu's button, found by its `aria-expanded`, rather than lose it with the panel. A modal dialog
 * over the menu keeps all three to itself, so the menu is still there once it closes.
 */
export function useDismiss(open: boolean, close: () => void, root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) {
      return;
    }

    const inDialog = () => document.querySelector('dialog[open]') !== null;

    // Whether a dialog was open over the menu at the last press, or as the menu opened behind it. A press then is the
    // dialog's, and so is the focus going back to the page as that press closes it, by when the dialog is not open.
    let covered = inDialog();

    const press = () => {
      covered = inDialog();
    };

    const away = (event: Event) => {
      if (!covered && !(event.target instanceof Node && root.current?.contains(event.target))) {
        close();
      }
    };

    const escape = (event: KeyboardEvent) => {
      const menu = root.current;

      if (event.key !== 'Escape' || covered) {
        return;
      }

      close();

      const focused = document.activeElement;

      // Asked once `close` has run, since the phone panel's sends the focus back to the control outside the bar that
      // opened it. The focus is on the body where the control last pressed in the menu has gone, as a cleared
      // notification does. Without a scroll to the button, since the reader may have scrolled away from it.
      if (focused === document.body || menu?.contains(focused)) {
        menu?.querySelector<HTMLElement>('[aria-expanded]')?.focus({ preventScroll: true });
      }
    };

    // On the way down to what was pressed, which can close the dialog itself, as the Pokédex's search does on Escape.
    document.addEventListener('pointerdown', press, { capture: true });
    document.addEventListener('keydown', press, { capture: true });

    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    document.addEventListener('keydown', escape);

    return () => {
      document.removeEventListener('pointerdown', press, { capture: true });
      document.removeEventListener('keydown', press, { capture: true });
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('focusin', away);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
}

/**
 * Spread onto the layer drawn behind an open panel at phone width, where nearly all the page beside a panel does
 * something when pressed: it closes the panel and takes the press. On the click, since a layer gone any sooner would
 * let that through to the page, or once the press turns into a scroll, which ends in no click.
 */
export const behindPanel = (close: () => void) => ({ class: 'menu-behind', onClick: close, onPointerCancel: close });

/** Whether the press under way began on the backdrop of the dialog it is in. */
let fromBackdrop = false;

/**
 * Whether the pointer is on the backdrop of the dialog hearing the event. A press there lands on the dialog itself, but
 * so does one on a gap between the dialog's own parts, so it has to be outside the dialog's box as well.
 */
function onBackdrop({ target, currentTarget, clientX: x, clientY: y }: TargetedMouseEvent<HTMLDialogElement>) {
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect();

  return target === currentTarget && (x < left || x > right || y < top || y > bottom);
}

/**
 * Spread onto a modal `<dialog>`, closes it on a click on the backdrop. The press has to begin there too, since
 * selecting text past the edge of the dialog ends in the same click. `closedby="any"` has the browser do this, but
 * Safari only from 27.3.
 */
export const closeOnBackdrop = {
  onPointerDown(event: TargetedMouseEvent<HTMLDialogElement>) {
    fromBackdrop = onBackdrop(event);
  },
  onClick(event: TargetedMouseEvent<HTMLDialogElement>) {
    if (fromBackdrop && onBackdrop(event)) {
      event.currentTarget.close();
    }
  },
};

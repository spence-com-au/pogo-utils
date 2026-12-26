/**
 * What the top bar's menus share: a click anywhere outside one, focus moving out of it, Escape or going to another page
 * closes it, the way any menu closes. One hook rather than a copy in each, so the notifications list, the settings
 * panel and the phone panel cannot come to close differently.
 *
 * Focus as well as the pointer, because the panels hang from the same corner of the bar. A pointer opening one
 * presses down outside the other first, which closes it; a keyboard press on a button fires its click with no
 * `pointerdown` at all, so without this, tabbing from the open bell to the gear and pressing Enter stacked both.
 *
 * With a finger the layer behind a panel closes it, and keeps the press from what is under it.
 *
 * And what the modal dialogs share, which the browser closes on Escape: a click on the backdrop closes one, and the
 * second press of a double click that opened one does nothing in it.
 */

import type { RefObject, TargetedMouseEvent, TargetedToggleEvent } from 'preact';
import { useEffect } from 'preact/hooks';

import { arrive, fromHash, isOpened, type Arrival } from './router.js';

/**
 * Close the menu under `root` on a pointer down or focus outside it, on Escape or on a new arrival, which Back makes
 * with no press on the page, for as long as it is open. Those last two put the focus on the menu's button, found by its
 * `aria-expanded`, rather than lose it with the panel. A modal dialog over the menu keeps the first three to itself, so
 * the menu is still there once it closes.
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

    const away = ({ target, type }: Event) => {
      const menu = root.current;

      // A press on words in the menu, which take no focus of their own, gives it to whatever around the menu can take
      // it. The reader is still in the menu, and closing it then would undo the press before it clicks.
      const around = type === 'focusin' && menu !== null && target instanceof Node && target.contains(menu);

      if (!covered && !around && !(target instanceof Node && menu?.contains(target))) {
        close();
      }
    };

    const shut = () => {
      const menu = root.current;

      close();

      const focused = document.activeElement;

      // Asked once `close` has run, since the phone panel's sends the focus back to the control outside the bar that
      // opened it. The focus is on the body where the control last pressed in the menu has gone, as a cleared
      // notification does. Without a scroll to the button, since the reader may have scrolled away from it.
      if (focused === document.body || menu?.contains(focused)) {
        menu?.querySelector<HTMLElement>('[aria-expanded]')?.focus({ preventScroll: true });
      }
    };

    const escape = ({ key }: KeyboardEvent) => {
      if (key === 'Escape' && !covered) {
        shut();
      }
    };

    let last: Arrival = { ...fromHash(location.hash), visit: 0, opened: isOpened() };

    // Going back from what a page opened over itself, as the Pokédex opens a species, is no new arrival, so a menu
    // behind that stays open, as it does behind any dialog.
    const moved = () => {
      const next = arrive(last, location.hash, isOpened(), true);

      if (next.page !== last.page || next.visit !== last.visit) {
        shut();
      }

      last = next;
    };

    // On the way down to what was pressed, which can close the dialog itself, as the Pokédex's search does on Escape.
    document.addEventListener('pointerdown', press, { capture: true });
    document.addEventListener('keydown', press, { capture: true });

    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    document.addEventListener('keydown', escape);
    window.addEventListener('hashchange', moved);

    return () => {
      document.removeEventListener('pointerdown', press, { capture: true });
      document.removeEventListener('keydown', press, { capture: true });
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('focusin', away);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('hashchange', moved);
    };
  }, [open]);
}

/**
 * Spread onto the layer drawn behind an open panel, or one of Search's lists, at phone width, where nearly all the page
 * beside one does something when pressed: it closes the panel and takes the press. On the click, since a layer gone any
 * sooner would let that through to the page, or once the press turns into a scroll, which ends in no click.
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
 * Closes a dialog as Escape does, which asks it first: an `onCancel` that prevents the event keeps it open. The
 * browser's own `requestClose()` does this, but Safari's only from 18.4.
 */
export function askToClose(dialog: HTMLDialogElement) {
  if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) {
    dialog.close();
  }
}

/**
 * Whether a click is the second press of a double one, which lands on whatever the first has just put under the
 * pointer, or a later one of the same run.
 */
export const isRepeated = ({ detail }: MouseEvent) => detail > 1;

/** Whether the dialog on show has been pressed since `awaitNewPress`, by a press other than a repeated one. */
let pressedAnew = false;

/**
 * Has a repeated press count for nothing in the dialog on show until it has had one of its own, as when it opens. For a
 * press that puts something else under the pointer, for the second press of a double one to land on.
 */
export function awaitNewPress() {
  pressedAnew = false;
}

/**
 * Spread onto a modal `<dialog>`, closes it on a click on the backdrop. The press has to begin there too, since
 * selecting text past the edge of the dialog ends in the same click. `closedby="any"` has the browser do this, but
 * Safari only from 27.3.
 *
 * A double click on what opens the dialog has its second press land on the backdrop, or on whatever part of the dialog
 * is there, such as a sheet's Done. So a repeated press counts for nothing until the dialog has had one of its own,
 * after which a button in it can be pressed as fast as the reader likes.
 */
export const closeOnBackdrop = {
  onBeforeToggle({ newState }: TargetedToggleEvent<HTMLDialogElement>) {
    if (newState === 'open') {
      awaitNewPress();
    }
  },
  onClickCapture(event: TargetedMouseEvent<HTMLDialogElement>) {
    if (!isRepeated(event)) {
      pressedAnew = true;
    } else if (!pressedAnew) {
      event.preventDefault();
      event.stopPropagation();
    }
  },
  onPointerDown(event: TargetedMouseEvent<HTMLDialogElement>) {
    fromBackdrop = onBackdrop(event);
  },
  onClick(event: TargetedMouseEvent<HTMLDialogElement>) {
    // A dialog may have stayed open to say something, which the second press of a double one comes too soon to answer.
    if (fromBackdrop && onBackdrop(event) && !isRepeated(event)) {
      askToClose(event.currentTarget);
    }
  },
};

/**
 * Keeps the keyboard's focus on something the reader can see. A browser drops it as the button that has it goes away or
 * is disabled, and brings what it goes to into the window even where a page keeps something pinned over that part.
 */

import type { RefObject, TargetedKeyboardEvent } from 'preact';
import { useEffect } from 'preact/hooks';

/**
 * Called just before a change that may take away the button with the focus. The focus then goes to the item now in its
 * place among `items`, or to the last of them where none is: to the button `within` that item, or to the item itself
 * where it holds none. So an item ahead of a list gets the focus once the list is empty.
 *
 * Only for a button that shows its focus, which one pressed with a mouse or a finger does not: moving that focus could
 * scroll the page, and would have the space bar press a button in place of scrolling.
 */
export function keepFocus(items: string, within?: string) {
  const pressed = document.activeElement;

  if (!pressed?.matches(':focus-visible')) {
    return;
  }

  const shown = () => [...document.querySelectorAll<HTMLElement>(items)].filter((item) => item.checkVisibility());
  const place = shown().findIndex((item) => item.contains(pressed));

  // Preact redraws in a microtask, so by the time a timeout runs the change is on the page.
  setTimeout(() => {
    const focused = document.activeElement;

    // A hidden button keeps the focus until the next frame. Anything else that has it is where the reader has gone.
    if (focused !== document.body && focused?.checkVisibility()) {
      return;
    }

    const left = shown();
    const next = left[place] ?? left.at(-1);

    ((within && next?.querySelector<HTMLElement>(within)) || next)?.focus();

    // Enter held down would press this one next, so one long press would take a whole list away.
    addEventListener('keydown', pressOnce);
    addEventListener('keyup', () => removeEventListener('keydown', pressOnce), { once: true });
  });
}

/**
 * Whether the focus is on nothing, as it is once the button that had it is disabled. The browser takes it off such a
 * button only as it next draws the page, so one that is disabled and still has it counts as well.
 */
export const isFocusLost = () => {
  const focused = document.activeElement;

  return focused === document.body || focused?.matches(':disabled') === true;
};

/**
 * As the `onKeyDown` of a button, or of what is around one, has Enter press it once however long it is held. A browser
 * presses whatever has the focus over and over while Enter is down, and only once for the space bar.
 */
export function pressOnce(event: KeyboardEvent) {
  if (event.repeat && event.key === 'Enter') {
    event.preventDefault();
  }
}

/**
 * What to spread on a button that is greyed out and does nothing while `when` holds. Not `disabled`, which drops the
 * focus and does not give it back once the button can be pressed again.
 */
export const greyed = (when: boolean, onClick: () => unknown) => ({
  'aria-disabled': when,
  'onClick': when ? undefined : () => void onClick(),
});

/**
 * Brings what Tab has reached into view, as the `onKeyUp` of a box that scrolls sideways. A browser can leave it where
 * it is while some of it is inside the box, though the edge of the box, or what is pinned over it, hides the rest. Told
 * by the key's `code`, as WebKit on Linux has no name for it while Shift is held.
 */
export function showTabbedTo({ code, target, currentTarget }: TargetedKeyboardEvent<HTMLElement>) {
  if (code === 'Tab' && target !== currentTarget) {
    (target as HTMLElement).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

/**
 * Takes an **Undo** away, by calling `expire`, once it has been there for `ms` since `offered` last changed. An
 * interval, so that one held for a reader who has the pointer or the focus on it goes once they have left it. Where
 * `ms` is `null` there is nothing to take away.
 */
export function useUndoExpiry(offered: unknown, ms: number | null, expire: () => void) {
  useEffect(() => {
    if (ms === null) {
      return;
    }

    const clear = setInterval(() => {
      if (document.querySelector('.undo:is(:hover, :focus-visible)') === null) {
        expire();
      }
    }, ms);

    return () => clearInterval(clear);
  }, [offered]);
}

/**
 * Hands the stylesheet the height of what a page keeps `pinned` to an edge of the window, as `--pinned-h` on its
 * `<main>`, or on what `within` matches where more of the page than that needs it: the room to keep clear there, as
 * for whatever the focus goes to. Followed rather than measured once, because it wraps on a phone and grows with what
 * is in it.
 */
export function usePinned(pinned: RefObject<HTMLElement | null>, within = 'main') {
  useEffect(() => {
    const bar = pinned.current;

    if (bar === null) {
      return;
    }

    const size = new ResizeObserver(() =>
      document.querySelector<HTMLElement>(within)?.style.setProperty('--pinned-h', `${bar.offsetHeight}px`),
    );

    size.observe(bar);

    return () => size.disconnect();
  }, []);
}

/** Keeps the keyboard's focus, which a browser drops as the button that has it goes away or is disabled. */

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

    // Enter held down presses whatever has the focus over and over, so one long press would take a whole list away.
    const held = (event: KeyboardEvent) => {
      if (event.repeat && event.key === 'Enter') {
        event.preventDefault();
      }
    };

    addEventListener('keydown', held);
    addEventListener('keyup', () => removeEventListener('keydown', held), { once: true });
  });
}

/**
 * What to spread on a button that is greyed out and does nothing while `when` holds. Not `disabled`, which drops the
 * focus and does not give it back once the button can be pressed again.
 */
export const greyed = (when: boolean, onClick: () => unknown) => ({
  'aria-disabled': when,
  'onClick': when ? undefined : () => void onClick(),
});

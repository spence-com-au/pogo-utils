/** Two quick presses a reader means as one, where the first moves the page under the pointer. */

import type { TargetedMouseEvent } from 'preact';

/**
 * How long after a press another may be meant for the same place, in milliseconds. #2179 saw the second tap of a pair
 * go astray with up to 400 ms between the two, which this clears.
 */
export const AGAIN = 500;

/** How far apart two quick presses meant for one place can land, in pixels, a finger being less exact than a mouse. */
const REACH = 40;

/**
 * Passes over a press that comes within `AGAIN` of this one and in the same place, on whatever is there by then, and
 * has `instead` take it. For a press that moves the page under the pointer: a filter's, which changes the height of the
 * box over the list, its ✕, an eye where hiding takes what it is on off the list or one that closes a dialog over it.
 * For one on the eye of something hidden too, which a second would hide again, or on an Undo that goes as it is
 * pressed. Not told by `isRepeated`, since a phone can count a second tap as a first one while a reader still means the
 * two as one. A press by the keyboard, or by the page itself as `pressAgain` makes, has no place, so none is taken for
 * a second of it, nor is it taken for one.
 */
export function passOverSecond({ clientX, clientY, detail }: MouseEvent, instead = () => {}) {
  if (detail === 0) {
    return;
  }

  const second = (event: MouseEvent) => {
    if (event.detail > 0 && Math.hypot(event.clientX - clientX, event.clientY - clientY) < REACH) {
      event.preventDefault();
      event.stopPropagation();

      // A third can follow it.
      stop();
      passOverSecond(event, instead);

      if (event.type === 'click') {
        instead();
      }
    }
  };

  const stop = () => {
    removeEventListener('mousedown', second, { capture: true });
    removeEventListener('click', second, { capture: true });
  };

  // A box takes the focus and a list opens as the mouse goes down, ahead of the click.
  addEventListener('mousedown', second, { capture: true });
  addEventListener('click', second, { capture: true });
  setTimeout(stop, AGAIN);
}

/**
 * For a press that moves the list its button is in, `buttons` being the selector of every one like it there: a second
 * press in the same place goes to the button now in that place in the list, rather than to what has moved under the
 * pointer. After a ✕ that is the one that has moved up into the gap, and nothing after the last.
 */
export function pressAgain(event: TargetedMouseEvent<HTMLElement>, buttons: string) {
  const listed = () => [...document.querySelectorAll<HTMLElement>(buttons)];
  const place = listed().indexOf(event.currentTarget);

  passOverSecond(event, () => listed()[place]?.click());
}

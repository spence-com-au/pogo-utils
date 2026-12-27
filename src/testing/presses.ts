/**
 * Presses on the window that come soon after one another, for a test of what a second does to a page that the first has
 * moved under the pointer.
 */

import { onTestFinished, vi } from 'vitest';

import { send } from './drawn.js';

/** The window with its clock held, and whether a press at a place on it reaches what is there. */
export function windowHeld() {
  const page = new EventTarget();

  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const reaches = (type: string, at: object) =>
    page.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), at));

  return (clientX: number, clientY: number, detail = 1) => {
    const at = { clientX, clientY, detail };
    const down = reaches('mousedown', at);

    return reaches('click', at) && down;
  };
}

/** The ✕s `page` draws, as `document` finds them. One that the page clicks itself is pressed nowhere on the window. */
export function crossesOf(page: () => Element) {
  const crosses = () =>
    [...page().getElementsByTagName('button')]
      .filter((button) => button.getAttribute('class') === 'drop')
      .map((button) => Object.assign(button, { click: () => pressCross(button, 0, 0, 0) }));

  vi.stubGlobal('document', {
    activeElement: null,
    addEventListener() {},
    getElementById: () => null,
    querySelectorAll: (selector: string) => (selector.endsWith('.drop') ? crosses() : []),
  });

  return crosses;
}

/** Presses a ✕ at a place on the window, as `send` does. */
export const pressCross = (cross: Element, clientX: number, clientY: number, detail = 1) =>
  send(cross, { type: 'click', currentTarget: cross, clientX, clientY, detail });

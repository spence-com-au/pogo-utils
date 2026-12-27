/** When a picture that failed to load is asked for again, by the sprite that draws one. */

import { h, options } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { Sprite } from './sprite.js';
import { drawn, send } from './testing/drawn.js';

let page: EventTarget;

beforeEach(() => {
  page = new EventTarget();
  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Tells the page something, which draws again what changes by it and runs its effects at once. */
function tell(change: () => void) {
  options.debounceRendering = (redraw) => redraw();
  options.requestAnimationFrame = (run) => run();
  change();
}

/** Preact sets them one at a time, and a browser asks for the picture at the `src`, too early for a later `lazy`. */
test('a sprite is made lazy before it is given its picture', () => {
  const root = drawn(h(Sprite, { src: 'pm25.icon.png', size: 96 }));
  const names = Array.from((root.firstChild as Element).attributes, ({ name }) => name);

  expect(names.filter((name) => name === 'loading' || name === 'src')).toEqual(['loading', 'src']);
});

test('a picture that failed is asked for again each time the browser is back online, and not before', () => {
  const root = drawn(h(Sprite, { src: 'pm25.icon.png', size: 96 }));
  const picture = () => root.firstChild as Element;
  const online = () => tell(() => page.dispatchEvent(new Event('online')));

  for (let times = 0; times < 2; times += 1) {
    const failed = picture();

    tell(() => send(failed, { type: 'error' }));
    expect(picture()).toBe(failed);
    expect(failed.getAttribute('class')).toBe('sprite missing');

    // Asked for by an `<img>` of its own, as the browser leaves the one that failed as it is.
    online();
    expect(picture()).not.toBe(failed);
    expect(picture().getAttribute('class')).toBe('sprite');
    expect(picture().getAttribute('src')).toBe('pm25.icon.png');
  }

  // The last of them arrived, so there is nothing to ask for.
  const arrived = picture();

  online();
  expect(picture()).toBe(arrived);
});

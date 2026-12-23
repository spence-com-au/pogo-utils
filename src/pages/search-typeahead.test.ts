/**
 * When the Search box turns back into pills after a press leaves it: once the press has clicked, so the taller box
 * does not move the button out from under it. Played on a bare `EventTarget`, each event sent in the task a browser
 * sends it in.
 */

import { beforeEach, expect, test } from 'vitest';

import { watchPresses } from './search-typeahead.js';

/** What happened, in order: the events the page was sent, and the change once it was made. */
let seen: string[];

let page: EventTarget;
let afterPress: ReturnType<typeof watchPresses>;

beforeEach(() => {
  seen = [];
  page = new EventTarget();
  afterPress = watchPresses(page, new AbortController().signal);
});

/** A pointer event with the mouse buttons down that a browser says are, or a mouse event. */
function send(type: string, buttons = 0) {
  seen.push(type);
  page.dispatchEvent(Object.assign(new Event(type), { buttons }));
}

/** The box left, which asks for the pills. */
const leave = () => afterPress(() => seen.push('pills'));

const nextTask = () => new Promise((resolve) => setTimeout(resolve));

test('a mouse button held keeps the pills back until it has been let go and clicked', async () => {
  send('pointerdown', 1);
  leave();
  await nextTask();
  send('pointermove', 1);
  await nextTask();

  expect(seen).not.toContain('pills');

  send('pointerup');
  send('click');
  await nextTask();

  expect(seen.slice(-3)).toEqual(['pointerup', 'click', 'pills']);
});

test('a finger has lifted before the box is left, and the pills wait for its click alone', async () => {
  send('pointerdown', 1);
  send('pointerup');
  leave();
  send('click');
  await nextTask();

  expect(seen).toEqual(['pointerdown', 'pointerup', 'click', 'pills']);
});

test('a mouse let go in a menu or a drag is told by its next move, and the pills are drawn once', async () => {
  send('pointerdown', 2);
  leave();
  await nextTask();
  send('pointermove');
  await nextTask();
  send('pointerup');
  await nextTask();

  expect(seen).toEqual(['pointerdown', 'pointermove', 'pills', 'pointerup']);
});

test('leaving the box by the keyboard waits for no press, not even one whose end was never seen', async () => {
  leave();
  await nextTask();
  send('pointerdown', 1);
  await nextTask();
  leave();
  await nextTask();

  expect(seen).toEqual(['pills', 'pointerdown', 'pills']);
});

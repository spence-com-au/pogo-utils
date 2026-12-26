/**
 * What the phone panel and the read bar say of the reader's Pokémon, read off them as they are drawn.
 */

import { h } from 'preact';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { inventoryStore } from './inventory-store.js';
import { ReadBar, Yours } from './phone.js';
import { drawn } from './testing/drawn.js';

/** What is drawn in the red of a failure. */
const failures = (part: Element) =>
  [...part.getElementsByTagName('span')]
    .filter((span) => span.getAttribute('class') === 'menu-failed')
    .map((span) => span.textContent.trim());

const yours = () => drawn(h(Yours, { held: null, lent: null, onForget: null }));

beforeEach(() => {
  Object.assign(inventoryStore, {
    status: { state: 'idle' },
    rows: [],
    readAt: Date.now(),
    unkept: false,
    folder: { name: 'PGSharp', asks: true },
  });
});

test('the Pokédex is said to be marked from them only once it is', () => {
  const MARKED = 'Shiny, XXL, XXS and 100% ones are marked on the Pokédex.';
  const marked = vi.spyOn(inventoryStore, 'marked', 'get').mockReturnValue(false);

  onTestFinished(() => marked.mockRestore());
  expect(yours().textContent).not.toContain(MARKED);

  marked.mockReturnValue(true);
  expect(yours().textContent).toContain(MARKED);
});

test('Pokémon that were read are not drawn as a failure', () => {
  expect(yours().textContent).toContain('0 Pokémon, read just now.');
  expect(failures(yours())).toEqual([]);
  expect(failures(drawn(h(ReadBar, null)))).toEqual([]);
});

test('a read that failed is, in the panel and on the read bar', () => {
  const reason = 'could not read the export: it is damaged or cut short.';

  inventoryStore.status = { state: 'failed', reason };

  expect(failures(yours())).toEqual([reason]);
  expect(failures(drawn(h(ReadBar, null)))).toEqual([reason]);
});

test('so is a read the browser could not save, and that alone', () => {
  inventoryStore.unkept = true;

  expect(failures(yours())).toEqual(['This browser could not save them, so they last until you close the page.']);
});

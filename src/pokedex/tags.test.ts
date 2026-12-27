/**
 * When the round buttons at the foot of the Pokédex are given room for their tags, and how much, on a stand-in for
 * their row that is told where each tag is, as nothing is laid out here.
 */

import { h, render } from 'preact';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { drawn } from '../testing/drawn.js';
import { makeRoom, useRoomForTags } from './tags.js';

/**
 * The tag of the button `at` this place in the `row`: from `left` to `right` across the screen while the buttons stand
 * evenly apart, and clear of the others and of the edges once there is room. The buttons are 56px across, and 32px with
 * the room, as on a phone zoomed in.
 */
function tagged(row: Set<string>, at: number, left: number, right: number) {
  const set = new Map<string, string>();
  const across = () => (row.has('roomy') ? 32 : 56);

  const parentElement = {
    get offsetHeight() {
      return across();
    },
    style: { setProperty: (name: string, value: string) => set.set(name, value) },
  };

  return {
    set,
    parentElement,
    get offsetLeft() {
      return (across() - (right - left)) / 2;
    },
    get offsetTop() {
      return across() - 9;
    },
    offsetHeight: 29,
    getBoundingClientRect: () => (row.has('roomy') ? { left: 100 * at + 10, right: 100 * at + 90 } : { left, right }),
  };
}

/** A row whose tags are `across` the screen while its buttons stand evenly apart. */
function rowOf(...across: [left: number, right: number][]) {
  const classes = new Set<string>();
  const tags = across.map(([left, right], at) => tagged(classes, at, left, right));

  const classList = {
    remove: (name: string) => classes.delete(name),
    toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
  };

  return { tags, roomy: () => classes.has('roomy'), element: { classList, querySelectorAll: () => tags } };
}

type Row = ReturnType<typeof rowOf>;

/** Whether `makeRoom` finds the row short of room. */
function short(row: Row) {
  makeRoom(row.element as unknown as HTMLElement);

  return row.roomy();
}

beforeEach(() => {
  vi.stubGlobal('document', { documentElement: { clientWidth: 390 } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('the buttons stand evenly apart while every tag is on the screen and clear of the next', () => {
  expect(short(rowOf([4, 88], [211, 278], [305, 384]))).toBe(false);
});

test('they are given room once a tag is over either edge of the screen or reaches the next', () => {
  expect(short(rowOf([-1, 93], [208, 282], [301, 388]))).toBe(true);
  expect(short(rowOf([4, 88], [211, 278], [298, 391]))).toBe(true);
  expect(short(rowOf([4, 88], [199, 305], [305, 384]))).toBe(true);
});

test('they stand evenly apart again once their tags have no need of the room', () => {
  const row = rowOf([-11, 103], [200, 289], [291, 397]);

  expect(short(row)).toBe(true);
  expect(short(row)).toBe(true);

  vi.stubGlobal('document', { documentElement: { clientWidth: 412 } });
  Object.assign(row.tags[0] as object, { getBoundingClientRect: () => ({ left: 4, right: 88 }) });
  expect(short(row)).toBe(false);
});

test('a button with the room is told how far its tag reaches out of it, which is no way for a narrower one', () => {
  const row = rowOf([-11, 103], [225, 253]);

  expect(short(row)).toBe(true);
  expect(row.tags.map(({ set }) => Object.fromEntries(set))).toEqual([
    { '--beside': '41px', '--below': '20px' },
    { '--beside': '0px', '--below': '20px' },
  ]);
});

test('the room follows the width of the row, the size of each tag and which buttons are in it', () => {
  /** Each observer still running, with what it calls and the elements it follows. */
  const running = new Map<object, { called: () => void; sized: unknown[] }>();

  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(called: () => void) {
        running.set(this, { called, sized: [] });
      }

      observe(element: unknown) {
        running.get(this)?.sized.push(element);
      }

      disconnect() {
        running.delete(this);
      }
    },
  );

  const row = rowOf([-11, 103], [200, 289]);

  const Page = ({ among }: { among: boolean }) => {
    useRoomForTags({ current: row.element as unknown as HTMLElement }, among);

    return null;
  };

  const page = drawn(h(Page, { among: false }));

  /** Draws the page again, twice over, as each drawing runs the effects of the one before. */
  const again = (among: boolean) => [1, 2].forEach(() => render(h(Page, { among }), page));

  again(false);

  const [first] = running.values();

  expect(first?.sized).toEqual([row.element, ...row.tags]);
  expect(row.roomy()).toBe(false);
  first?.called();
  expect(row.roomy()).toBe(true);

  again(true);
  expect(running.size).toBe(1);
  expect([...running.values()]).not.toContain(first);
});

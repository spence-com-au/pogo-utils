/** When `useEachMinute` asks for its component to be drawn again, on a bare `EventTarget` for a document. */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { useEachMinute } from './each-minute.js';

const redraw = vi.fn();
let leave: () => void;

vi.mock('preact/hooks', () => ({
  useState: () => [0, redraw],
  useEffect: (effect: () => () => void) => (leave = effect()),
}));

/** Takes the page out of view or brings it back, as the browser tells it. */
function see(hidden: boolean) {
  Object.assign(document, { hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  redraw.mockClear();
  useEachMinute();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('draws again each minute', () => {
  vi.advanceTimersByTime(59_999);
  expect(redraw).not.toHaveBeenCalled();

  vi.advanceTimersByTime(1);
  expect(redraw).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(60_000);
  expect(redraw).toHaveBeenCalledTimes(2);
});

test('draws nothing while the page is out of view, and at once as it comes back', () => {
  see(true);
  vi.advanceTimersByTime(600_000);
  expect(redraw).not.toHaveBeenCalled();

  see(false);
  expect(redraw).toHaveBeenCalledTimes(1);
});

test('lets go of its timer and its listener with the component', () => {
  leave();
  vi.advanceTimersByTime(600_000);
  see(false);

  expect(redraw).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

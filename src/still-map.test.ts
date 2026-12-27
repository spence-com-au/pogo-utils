/** How the Map moves for a reader who asked for less movement, on a stand-in for Leaflet's map. */

import type * as L from 'leaflet';
import { afterEach, expect, test, vi } from 'vitest';

import { goStraight } from './still-map.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A map whose reader has the setting at `less`, what it was asked to slide by and how, and a start of a drag. */
function open(less: { matches: boolean }) {
  const slides: unknown[] = [];
  const heard = new Map<string, () => void>();

  const map = {
    options: { inertia: true },
    panBy: (...slide: unknown[]) => slides.push(slide),
    on: (type: string, act: () => void) => heard.set(type, act),
  };

  vi.stubGlobal('matchMedia', (query: string) => (query === '(prefers-reduced-motion: reduce)' ? less : {}));
  goStraight(map as unknown as L.Map);

  const glides = () => {
    heard.get('dragstart')?.();

    return map.options.inertia;
  };

  return { slides, glides, map: map as unknown as L.Map };
}

test('a map moves without a slide or a glide for as long as the reader asks for less movement', () => {
  const less = { matches: true };
  const { map, slides, glides } = open(less);

  map.panBy([80, 0]);
  map.panBy([0, 80], { animate: true, noMoveStart: true });

  expect(slides).toEqual([
    [[80, 0], { animate: false }],
    [[0, 80], { animate: false, noMoveStart: true }],
  ]);
  expect(glides()).toBe(false);

  // Changed while the page is open.
  less.matches = false;
  map.panBy([80, 0], { duration: 1 });

  expect(slides.at(-1)).toEqual([[80, 0], { duration: 1 }]);
  expect(glides()).toBe(true);
});

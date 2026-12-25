/**
 * What `--config` does to `DEFAULTS`: a file that changes one tap changes that tap, and leaves every other setting as
 * it was rather than dropping the rest of its group. What it refuses, a setting that does not exist among it. And that
 * the taps `DEFAULTS` gives land on what they are for on a phone of any shape.
 */

import { configWith, DEFAULTS, tapOn, type Tap } from './config.mts';
import { decodePng, rgb, type Colour, type Image } from '../../core/png.mts';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// `toEqual` where the whole config is compared, `configWith` spelling out the `user` that `DEFAULTS` leaves out.
test('an empty file is the defaults', () => {
  expect(configWith({})).toEqual(DEFAULTS);
});

test('one tap changed leaves the rest of the taps, and every other group, as they were', () => {
  const config = configWith({ taps: { closeDetail: [0.5, 0.2] } });

  expect(config.taps).toStrictEqual({ ...DEFAULTS.taps, closeDetail: [0.5, 0.2] });
  expect({ ...config, taps: DEFAULTS.taps }).toEqual(DEFAULTS);
});

test('one swipe or wait changed leaves the rest of its group as it was', () => {
  const swipe = [
    [0.9, 0.5],
    [0.1, 0.5],
  ];

  expect(configWith({ swipes: { next: swipe } }).swipes).toStrictEqual({ ...DEFAULTS.swipes, next: swipe });
  expect(configWith({ waits: { launch: 5000 } }).waits).toStrictEqual({ ...DEFAULTS.waits, launch: 5000 });
});

test.for([
  [{ taps: { mainMenu: [0.5] } }, 'a tap is two fractions of the screen'],
  [{ taps: { mainMenu: [540, 2100] } }, 'a tap is two fractions of the screen'],
  [{ swipes: { next: [0.85, 0.3] } }, 'a swipe is two taps'],
  [{ waits: { launch: '30s' } }, 'a wait is a number of milliseconds'],
  [{ waits: { launch: -1 } }, 'a wait is a number of milliseconds'],
  [{ waits: { lanuch: 30000 } }, 'it is not one of launch, tap'],
  [{ waits: 30000 }, 'refusing "waits" 30000: it is not an object of settings'],
  [{ tap: { mainMenu: [0.1, 0.1] } }, 'refusing "tap": it is not one of package, user, taps, swipes, waits'],
  [[], 'refusing []: it is not an object of settings'],
  [null, 'refusing null: it is not an object of settings'],
] as const)('%j is refused', ([overrides, reason]) => {
  expect(() => configWith(overrides)).toThrow(reason);
});

test('a package is refused unless it is a string', () => {
  expect(configWith({ package: 'com.example.game' }).package).toBe('com.example.game');
  expect(() => configWith({ package: { name: 'com.example.game' } })).toThrow('not an Android package name');
  expect(() => configWith({ package: 5 })).toThrow('not an Android package name');
});

test('a package that is not an Android package name is refused', () => {
  expect(() => configWith({ package: 'com.example.game; reboot' })).toThrow('not an Android package name');
});

test('a "user" is taken where it is a whole number and refused otherwise', () => {
  expect(configWith({ user: 10 }).user).toBe(10);
  expect(configWith({}).user).toBeUndefined();
  expect(() => configWith({ user: -1 })).toThrow('an Android user is a whole number');
  expect(() => configWith({ user: '10' })).toThrow('an Android user is a whole number');
});

const capture = (file: string) => decodePng(readFileSync(new URL(file, import.meta.url)));

/**
 * The colour `right` and `below` widths from `tap` on a phone `shape` times as tall as it is wide. The game pins the
 * main menu and the map's Poké Ball to the foot of the screen, so what such a phone draws there is the foot of `image`,
 * and the place is found up from it.
 */
function under(image: Image, shape: number, tap: Tap, right = 0, below = 0): Colour {
  const { width, height } = image;
  const [x, y] = tapOn(tap, { width, height: width * shape });

  return rgb(image, (x + right) * width, height + ((y - 1) * shape + below) * width);
}

describe.each([
  ['16:9', 16 / 9],
  ['19:9', 19 / 9],
  ['20:9', 20 / 9],
  ['21:9', 21 / 9],
])('on a %s phone', (_, shape) => {
  test.each(['fixtures/pokedex/map.png', '../battle/fixtures/menu-pixel8-map.png'])(
    'the main menu is opened by the red of the Poké Ball in %s',
    (file) => {
      const [r, g, b] = under(capture(file), shape, DEFAULTS.taps.mainMenu);

      expect(r).toBeGreaterThan(220);
      expect(Math.max(g, b)).toBeLessThan(90);
    },
  );

  // The teal ring round the button, which nothing else is drawn as far from its middle as.
  test.each(['fixtures/pokedex/menu.png', '../search/fixtures/menu.png'])(
    'the Pokédex is opened by the middle of its button in %s',
    (file) => {
      const menu = capture(file);

      const ring = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].map(([right = 0, below = 0]) => {
        for (let widths = 0.055; widths < 0.1; widths += 1 / menu.width) {
          const [r, g] = under(menu, shape, DEFAULTS.taps.pokedexButton, right * widths, below * widths);

          if (r < 90 && g > 90) {
            return widths;
          }
        }

        return Infinity;
      });

      expect(Math.max(...ring)).toBeLessThan(0.075);
      expect(Math.min(...ring)).toBeGreaterThan(0.065);
    },
  );
});

test('a tap a file gives is the same fraction of a screen of any shape', () => {
  const { pokedexButton } = configWith({ taps: { pokedexButton: [0.25, 0.6] } }).taps;

  expect(tapOn(pokedexButton, { width: 1080, height: 1920 })).toStrictEqual([0.25, 0.6]);
  expect(tapOn(pokedexButton, { width: 1080, height: 2520 })).toStrictEqual([0.25, 0.6]);
});

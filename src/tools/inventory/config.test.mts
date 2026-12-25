/**
 * What `--config` does to `DEFAULTS`: a file that changes one tap changes that tap, and leaves every other setting as
 * it was rather than dropping the rest of its group. And what it refuses, a setting that does not exist among it.
 */

import { configWith, DEFAULTS } from './config.mts';
import { expect, test } from 'vitest';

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

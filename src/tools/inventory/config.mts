/**
 * Where the phone is tapped and swiped, and how long each animation is given, for the Pokédex walk `pnpm inventory`
 * drives, which takes a `--config` file over `DEFAULTS`.
 */

import { GAME_PACKAGE, launchable } from '../../core/adb.mts';
import { BOTTOM, place, type Size } from '../battle/layout.mts';

export type Point = [number, number];

/**
 * Where to tap: a point as fractions of the screen's width and height, which is all a `--config` file gives, or where
 * that point is on a screen of a given size, for what the game does not draw at one fraction of every screen.
 */
export type Tap = Point | ((screen: Size) => Point);

/** Where `tap` is on `screen`, as fractions of its width and height. */
export const tapOn = (tap: Tap, screen: Size): Point => (typeof tap === 'function' ? tap(screen) : tap);

export interface Config {
  package: string;

  /**
   * The Android user whose copy of the game to drive: 0 for the personal profile, 10 for a work profile where there is
   * one. Left out, it is the user of the game in front, or the only one it is installed for; a phone with a copy in
   * each profile and neither in front is refused rather than guessed at, the two being signed in to different trainers.
   */
  user?: number;
  swipes: {
    /** From one Pokémon to the next. */
    next: [Point, Point];
  };

  /** Where to tap where OCR cannot find the control by name. */
  taps: {
    /** The Poké Ball on the map that opens the main menu. */
    mainMenu: Tap;

    /** The close button at the foot of the detail screen, which a Pokédex entry and its grid have in the same place. */
    closeDetail: Tap;

    /**
     * The Pokédex button in the main menu. Tapped blind rather than found by its label, because that label sits above
     * the icon rather than inside it and tapping it dismisses the menu.
     */
    pokedexButton: Tap;
  };

  /** How long to let each animation settle before the next screenshot, in milliseconds. */
  waits: {
    launch: number;
    tap: number;
    swipe: number;
    scroll: number;
    menu: number;
    search: number;
  };
}

export const DEFAULTS: Config = {
  package: GAME_PACKAGE,
  taps: {
    // Near its top, where `towardsMenu` looks for it from.
    mainMenu: (screen) => place([0.5, -0.19], BOTTOM, screen),

    closeDetail: [0.5, 0.93],

    // The button's middle, 0.848 widths above the foot on a Pixel 4 XL in `fixtures/pokedex/menu.png` and on a Pixel 8
    // Pro in `../search/fixtures/menu.png`.
    pokedexButton: (screen) => place([0.222, -0.848], BOTTOM, screen),
  },
  swipes: {
    next: [
      [0.85, 0.3],
      [0.15, 0.3],
    ],
  },
  waits: { launch: 30000, tap: 900, swipe: 1100, scroll: 800, menu: 800, search: 1500 },
};

/** Whether `value` names an Android user, which is a whole number: 0, 10, 11 and on. */
const isUser = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

/** Whether `value` is a place on the screen, as fractions of its width and height. */
const isPoint = (value: unknown): value is Point =>
  Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number' && n >= 0 && n <= 1);

/** What each setting in a group must be, checked by `test` and named in the refusal by `is`. */
const SETTINGS = {
  taps: { test: isPoint, is: 'a tap is two fractions of the screen, across and down' },
  swipes: {
    test: (value: unknown) => Array.isArray(value) && value.length === 2 && value.every(isPoint),
    is: 'a swipe is two taps, from and to',
  },
  waits: {
    test: (value: unknown) => Number.isFinite(value) && (value as number) >= 0,
    is: 'a wait is a number of milliseconds',
  },
};

/** `value`, refused unless it is an object whose every key is one of `names`: the whole file, or the group `within`. */
function settingsOf(value: unknown, names: readonly string[], within?: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(
      `refusing ${within ? `"${within}" ` : ''}${JSON.stringify(value)}: it is not an object of settings`,
    );
  }

  const stray = Object.keys(value).find((key) => !names.includes(key));

  if (stray !== undefined) {
    throw new Error(`refusing "${within ? `${within}.` : ''}${stray}": it is not one of ${names.join(', ')}`);
  }

  return value as Record<string, unknown>;
}

/** The settings `overrides` gives in one group, each refused unless it is one of that group's and of its kind. */
function group<K extends keyof typeof SETTINGS>(name: K, overrides: unknown): Partial<Config[K]> {
  if (overrides === undefined) {
    return {};
  }

  for (const [key, value] of Object.entries(settingsOf(overrides, Object.keys(DEFAULTS[name]), name))) {
    if (!SETTINGS[name].test(value)) {
      throw new Error(`refusing "${name}.${key}" ${JSON.stringify(value)}: ${SETTINGS[name].is}`);
    }
  }

  return overrides as Partial<Config[K]>;
}

/** Every setting a file can give, spelt out because `DEFAULTS` leaves `user` out. */
const NAMES: readonly (keyof Config)[] = ['package', 'user', 'taps', 'swipes', 'waits'];

/**
 * `DEFAULTS` with what a JSON file holds laid over it one level deep, so a file can change one tap and restate nothing
 * else. A setting that does not exist or is not of its kind is refused here, before the phone is driven, rather than
 * ignored or found out partway in.
 */
export function configWith(file: unknown): Config {
  const overrides: Partial<Record<keyof Config, unknown>> = settingsOf(file, NAMES);
  const { package: name = DEFAULTS.package } = overrides;

  if (typeof name !== 'string' || !launchable(name)) {
    throw new Error(`refusing "package" ${JSON.stringify(name)}: it is not an Android package name`);
  }

  if (overrides.user !== undefined && !isUser(overrides.user)) {
    throw new Error(`refusing "user" ${JSON.stringify(overrides.user)}: an Android user is a whole number`);
  }

  return {
    package: name,
    user: isUser(overrides.user) ? overrides.user : DEFAULTS.user,
    taps: { ...DEFAULTS.taps, ...group('taps', overrides.taps) },
    swipes: { ...DEFAULTS.swipes, ...group('swipes', overrides.swipes) },
    waits: { ...DEFAULTS.waits, ...group('waits', overrides.waits) },
  };
}

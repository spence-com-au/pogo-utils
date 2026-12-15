/**
 * Where the phone is tapped and swiped, and how long each animation is given, for the Pokédex walk `pnpm inventory`
 * drives, which takes a `--config` file over `DEFAULTS`.
 */

import { GAME_PACKAGE, launchable } from '../../core/adb.mts';

export type Point = [number, number];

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

  /** Where to tap, as fractions of the screen's width and height. Used where OCR cannot find the control by name. */
  taps: {
    /** The Poké Ball on the map that opens the main menu. */
    mainMenu: Point;

    /** The close button at the foot of the detail screen, which a Pokédex entry and its grid have in the same place. */
    closeDetail: Point;

    /**
     * The Pokédex button in the main menu. Tapped blind rather than found by its label, because that label sits above
     * the icon rather than inside it and tapping it dismisses the menu.
     */
    pokedexButton: Point;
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
    mainMenu: [0.5, 0.91],
    closeDetail: [0.5, 0.93],
    pokedexButton: [0.25, 0.6],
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

/** The settings `overrides` gives in one group, each refused unless it is one of that group's and of its kind. */
function group<K extends keyof typeof SETTINGS>(name: K, overrides: unknown): Partial<Config[K]> {
  if (overrides === undefined) {
    return {};
  }

  if (typeof overrides !== 'object' || overrides === null || Array.isArray(overrides)) {
    throw new Error(`refusing "${name}" ${JSON.stringify(overrides)}: it is not an object of settings`);
  }

  for (const [key, value] of Object.entries(overrides)) {
    if (!Object.hasOwn(DEFAULTS[name], key)) {
      throw new Error(`refusing "${name}.${key}": it is not one of ${Object.keys(DEFAULTS[name]).join(', ')}`);
    }

    if (!SETTINGS[name].test(value)) {
      throw new Error(`refusing "${name}.${key}" ${JSON.stringify(value)}: ${SETTINGS[name].is}`);
    }
  }

  return overrides as Partial<Config[K]>;
}

/**
 * `DEFAULTS` with a JSON file laid over it one level deep, so a file can change one tap and restate nothing else. A
 * setting that is not of its kind is refused here, before the phone is driven, rather than partway in.
 */
export function configWith(overrides: Partial<Record<keyof Config, object | string | number>>): Config {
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

/**
 * `saved.mts`'s reads of the game's search panel and its input bar against captures of them on a Pixel 8 Pro, and of
 * the panel on a Pixel 4 XL, the `xl-` ones.
 */

import { CLOSED, Device } from '../../core/adb.mts';
import { crop, decodePng, type Image } from '../../core/png.mts';
import { ocr } from '../../core/ocr.mts';
import { useWasmEngine } from '../../core/node/test-wasm.mts';
import { said } from '../../errors.ts';
import { barOf, panelOf, phoneFavourites } from './saved.mts';
import { Unnamed } from './unnamed.mts';
import { readFileSync } from 'node:fs';
import { afterAll, expect, test } from 'vitest';

afterAll(useWasmEngine());

const GAME = 'com.nianticlabs.pokemongo';

const fixture = (file: string) => readFileSync(new URL(`fixtures/${file}`, import.meta.url));

/** `make`'s image for each key, made once. */
function once<K>(make: (key: K) => Image): (key: K) => Image {
  const images = new Map<K, Image>();

  return (key) => {
    const image = images.get(key) ?? make(key);
    images.set(key, image);

    return image;
  };
}

const capture = once((file: string) => decodePng(fixture(file)));

/**
 * In place of a phone's `screencap`, its `Device.screenshot` answering a capture already decoded: a look at the screen
 * takes two of them or more, and decoding them is most of what one costs.
 */
const undecoded = () => Promise.reject(new Error('the captures are decoded already'));

const panelIn = async (image: Image) => {
  const found = panelOf(await ocr(image), image);

  return found && { ...found, tiles: found.tiles.map(([x, y]) => [Math.round(x), Math.round(y)]) };
};

const panel = (file: string) => panelIn(capture(file));

/** How a screen is laid out: the map and the main menu on the foot, and the search panel hung from the top edge. */
type Hung = 'foot' | 'top';

/**
 * `image` as a screen of `ratio`, height over width, would show it, by the game's own layout: everything keeps its size
 * and its distance from the edge it is `hung` from. The panel's `×` floats over it, on the foot whatever is beneath.
 */
function reshaped(image: Image, ratio: number, hung: Hung): Image {
  const { width, height } = image;
  const tall = Math.round(width * ratio);
  const data = new Uint8Array(width * tall * 4);

  /** Row `y` of the new screen between columns `start` and `end`, copied from row `from`, or the nearest there is. */
  const copy = (y: number, from: number, start = 0, end = width) => {
    const row = Math.max(0, from) * width;

    data.set(image.data.subarray((row + start) * 4, (row + end) * 4), (y * width + start) * 4);
  };

  const [left, right, close] = [0.43, 0.57, 0.2].map((widths) => Math.round(widths * width)) as [
    number,
    number,
    number,
  ];

  for (let y = 0; y < tall; y++) {
    const onFoot = y + height - tall;

    copy(y, hung === 'foot' ? onFoot : Math.min(y, height - close - 1));

    if (hung === 'top' && y >= tall - close) {
      copy(y, onFoot, left, right);
    }
  }

  return { width, height: tall, data };
}

const ROW = [157, 388, 619, 850];

test.each([
  ['compact-1.png', [[504, 632]]],
  [
    'compact-2.png',
    [
      [388, 632],
      [619, 632],
    ],
  ],
  ['compact-5.png', [...ROW.map((x) => [x, 632]), [157, 1016]]],
  ['compact-7.png', [...ROW.map((x) => [x, 632]), ...ROW.slice(0, 3).map((x) => [x, 1016])]],

  // The fifth favourite is named `Special`, as Send to phone names `Special moves`, the same word as a header.
  [
    'compact-11.png',
    [...ROW.map((x) => [x, 632]), ...ROW.map((x) => [x, 1016]), ...ROW.slice(0, 3).map((x) => [x, 1400])],
  ],
])("the compact view's favourites on %s, and none of Recommended's search tiles", async (file, tiles) => {
  const found = await panel(file);

  expect(found?.view).toBe('compact');
  expect(found?.overflows).toBe(false);
  expect(found?.tiles.map(([x, y]) => [x, y].map((n) => Math.round((n as number) / 4) * 4))).toEqual(
    tiles.map(([x, y]) => [x, y].map((n) => Math.round((n as number) / 4) * 4)),
  );
});

// `expanded-dimmed.png` is the game drawn 12% darker, as this phone sometimes draws it: the tiles at 44,125,130.
test.each(['expanded.png', 'expanded-dimmed.png'])(
  "the expanded view's recent searches, newest first, end at Special, on %s",
  async (file) => {
    const found = await panel(file);

    expect(found?.view).toBe('expanded');
    expect(found?.tiles).toHaveLength(4);
    expect(found?.tiles[0]?.[0]).toBeLessThan(200);
  },
);

const XL_ROW = [225, 555, 885, 1215];

// A Pixel 4 XL draws the teal at 77,140,147. With no favourites the game puts the recent searches in their place, and
// all 12 it keeps fit on the screen, two-line names and all.
test.each([
  ['xl-compact-0.png', []],
  ['xl-compact-1.png', [[720, 870]]],
  ['xl-compact-12.png', [870, 1420, 1968].flatMap((y) => XL_ROW.map((x) => [x, y]))],
])("the compact view's favourites on a Pixel 4 XL's %s", async (file, tiles) => {
  const found = await panel(file);

  expect(found?.view).toBe('compact');
  expect(found?.overflows).toBe(false);
  expect(found?.tiles.map(([x, y]) => [x, y].map((n) => Math.round((n as number) / 8) * 8))).toEqual(
    tiles.map(([x, y]) => [x, y].map((n) => Math.round((n as number) / 8) * 8)),
  );
});

/**
 * PGSharp's sidebar runs down the left edge and over the first letters of a header, from 18 to 81 of 1008 pixels across
 * on `compact-11.png`. No capture kept has it beside the header after the first section, so its grey is drawn on here,
 * all the way down.
 */
test.each([
  ['compact-11.png', 11],
  ['xl-compact-12.png', 12],
  ['expanded.png', 4],
])("the first section on %s ends at the next one's header with a sidebar over its start", async (file, tiles) => {
  const image = capture(file);
  const { width, height } = image;
  const data = Uint8Array.from(image.data);

  for (let y = 0; y < height; y++) {
    const [left, right] = [18, 81].map((x) => Math.round((x / 1008) * width)) as [number, number];

    data.fill(128, (y * width + left) * 4, (y * width + right) * 4);
  }

  const found = await panelIn({ width, height, data });

  expect(found?.overflows).toBe(false);
  expect(found?.tiles).toHaveLength(tiles);
});

test('a 16:9 screen, the squattest the walk takes, shows all 12 favourites and the header after them', async () => {
  const found = await panelIn(reshaped(capture('xl-compact-12.png'), 16 / 9, 'top'));

  expect(found?.tiles).toHaveLength(12);
  expect(found?.overflows).toBe(false);
});

test.each(['manage.png', 'menu.png', 'rename.png'])('no panel on %s', async (file) => {
  expect(await panel(file)).toBeNull();
});

test("the input bar's whole string, escapes undone, its OK and its top", () => {
  expect(barOf(fixture('focused.xml').toString(), GAME)).toEqual({
    text: 't07 & costume & !shiny & !lucky & !shadow & !purified & !legendary & !mythical',
    ok: [893, 1345],
    top: 1294,
  });
});

test('no input bar while the search box is not focused, the game showing nothing to the dump', () => {
  expect(barOf(fixture('unfocused.xml').toString(), GAME)).toBeNull();
});

type Screen = 'map' | 'menu' | 'storage' | 'panel';

/** Where a control is drawn, in widths: how far across, down from the top edge or up from the foot, and how far out. */
type Control = { x: number; reach: number } & ({ top: number } | { foot: number });

/** The controls each phone's captures draw, measured at the pixel, and the same from the foot on both phones. */
const BALL: Control = { x: 0.5, foot: 0.1436, reach: 0.052 };
const POKEMON: Control = { x: 0.222, foot: 0.36, reach: 0.07 };
const CLOSE: Control = { x: 0.5, foot: 0.131, reach: 0.05 };

const DIALLER = 'com.android.dialer';

/** What has touched a phone, and the app in front of it: the game, until another comes forward as touch `at` lands. */
function touching(at = Infinity) {
  const touches: string[] = [];

  return { touches, front: (): string => (touches.length < at ? GAME : DIALLER) };
}

/**
 * A phone running the game from the map to the search panel and back, showing captures and answering only taps inside
 * the controls drawn on them: any other fails the walk. It holds one favourite, or those its `panel` shows.
 */
function game(
  screens: Readonly<Record<Screen, Image>>,
  { row, tile }: { row: Readonly<Record<'storage' | 'panel', number>>; tile: Control },
  { touches, front } = touching(),
) {
  let screen: Screen = 'map';
  let keyboard = false;

  const { width, height } = screens.map;

  const hit = ([x, y]: readonly [number, number], control: Control) =>
    Math.hypot(
      x / width - control.x,
      ('top' in control ? y : height - y) / width - ('top' in control ? control.top : control.foot),
    ) <= control.reach;

  const tapped = (at: readonly [number, number]) => {
    const open = screen === 'storage' || screen === 'panel' ? screen : null;

    if (screen === 'map' && hit(at, BALL)) {
      screen = 'menu';
    } else if (screen === 'menu' && hit(at, POKEMON)) {
      screen = 'storage';
    } else if (open && [0.595, 0.917].some((x) => hit(at, { x, top: row[open], reach: 0.05 }))) {
      screen = 'panel';
      keyboard = true;
    } else if (screen === 'panel' && hit(at, { x: 0.096, top: row.panel, reach: 0.03 })) {
      screen = 'storage';
    } else if (screen === 'storage' && hit(at, CLOSE)) {
      screen = 'map';
    } else if (!(screen === 'panel' && hit(at, tile))) {
      throw new Error(`a tap at ${at.join(',')} missed on the ${screen}`);
    }
  };

  const device = new Device({
    state: () => Promise.resolve('device'),
    shell: async (args) => {
      const [command, what, ...rest] = args;

      if (command === 'input') {
        touches.push(args.join(' '));
      }

      if (command === 'input' && what === 'tap') {
        tapped(rest.map(Number) as [number, number]);
      } else if (command === 'input') {
        // Escape, which drops the keyboard.
        expect(args).toEqual(['input', 'keyevent', '111']);
        keyboard = false;
      } else if (command === 'uiautomator') {
        return fixture(keyboard ? 'focused.xml' : 'unfocused.xml');
      }

      return new TextEncoder().encode(
        what === 'input_method' ? `mInputShown=${keyboard}` : `mCurrentFocus=Window{81ff99a u0 ${front()}/.Main}`,
      );
    },
    screencap: undecoded,
  });

  device.screenshot = () => Promise.resolve(screens[screen]);

  return { device, showing: () => screen };
}

const PIXEL_8_PRO = {
  files: {
    map: '../../battle/fixtures/menu-pixel8-map.png',
    menu: 'menu.png',
    storage: 'storage.png',
    panel: 'compact-1.png',
  },
  row: { storage: 0.325, panel: 0.347 },
  tile: { x: 0.5, top: 0.627, reach: 0.08 },
};

const PIXEL_4_XL = {
  files: {
    map: '../../battle/fixtures/menu-map.png',
    menu: 'xl-menu.png',
    storage: 'xl-compact-1.png',
    panel: 'xl-compact-1.png',
  },
  row: { storage: 0.325, panel: 0.325 },
  tile: { x: 0.5, top: 0.604, reach: 0.08 },
};

// The two phones captured, then their captures laid out as the game would on shapes neither has.
test.concurrent.each([
  ['a Pixel 8 Pro', PIXEL_8_PRO, null],
  ['a Pixel 4 XL', PIXEL_4_XL, null],
  ['a 16:9 screen', PIXEL_4_XL, 16 / 9],
  ['a 21:9 screen', PIXEL_8_PRO, 21 / 9],
])(
  'a read taps only what it means to, there and back, on %s',
  { timeout: 60_000 },
  async (_, { files, row, tile }, ratio) => {
    const screenOf = (name: Screen) => {
      const image = capture(files[name]);

      return ratio === null ? image : reshaped(image, ratio, name === 'map' || name === 'menu' ? 'foot' : 'top');
    };

    const { device, showing } = game(
      { map: screenOf('map'), menu: screenOf('menu'), storage: screenOf('storage'), panel: screenOf('panel') },
      { row, tile },
    );
    const favourites = phoneFavourites(device);

    expect(await favourites.read()).toEqual([barOf(fixture('focused.xml').toString(), GAME)?.text]);
    expect(showing()).toBe('panel');

    await favourites.close();
    expect(showing()).toBe('map');
  },
);

/** Where `dialogDown` shows the dialog's Cancel, in pixels. */
const CANCEL = [504, 1381] as const;

/**
 * The Set Search Name dialog with the keyboard down, as a Pixel 11 Pro XL shows it, cut from its middle to the size of
 * a Pixel 8 Pro's screen. The capture is of the dialog alone, all around it and the name in its box painted over. Its
 * Cancel is painted over too where `cancel` is false.
 */
const dialogDown = once((cancel: boolean) => {
  const down = crop(capture('rename-down.png'), 36, 80, 1008, 2244);

  if (!cancel) {
    down.data.fill(255, (CANCEL[1] - 40) * down.width * 4, (CANCEL[1] + 40) * down.width * 4);
  }

  return down;
});

/**
 * The search panel on a Pixel 8 Pro holding one favourite, which a send saves a second to and names, answering taps on
 * the controls its captures show, and on the way back to the map. Its `views` and `write` stand in for `Views.dex`, and
 * `typed` is what `input text` was sent. `cancel` is whether the dialog's Cancel can be read, and `dropped` whether the
 * game drops the tap on Rename, leaving the Manage sheet up. `corrects` is what the keyboard makes of a text, `front`
 * the app in front and `touches` what has touched the phone.
 */
function saving({
  cancel = true,
  dropped = false,
  corrects = (text: string) => text,
  front = (): string => GAME,
  touches = [] as string[],
} = {}) {
  const files = {
    compact: 'compact-1.png',
    expanded: 'expanded.png',
    manage: 'manage.png',
    rename: 'rename.png',
    storage: 'storage.png',
    map: '../../battle/fixtures/menu-pixel8-map.png',
  };
  const favourites: { query: string; name: string }[] = [];
  const typed: string[] = [];
  let screen: keyof typeof files = 'compact';
  let box = '';
  let recent = '';
  let name = '';

  /** What the input bar holds, null while the keyboard is down. */
  let bar: string | null = null;

  const near = ([x, y]: readonly number[], [atX, atY]: readonly [number, number]) =>
    Math.hypot((x as number) - atX, (y as number) - atY) < 45;

  const tapped = (at: readonly number[]) => {
    if (bar !== null && near(at, [893, 1345])) {
      if (screen === 'rename') {
        name = bar;
      } else {
        box = bar;
        recent = bar;
      }

      bar = null;
    } else if (screen === 'rename' && near(at, [504, 1004])) {
      bar = name;
    } else if (screen === 'rename' && near(at, [504, 1205])) {
      (favourites.at(-1) as { name: string }).name = name;
      screen = 'compact';
    } else if (screen === 'rename' && cancel && near(at, CANCEL)) {
      screen = 'compact';
    } else if (screen === 'rename' && (near(at, [97, 350]) || near(at, [504, 2112]))) {
      // The search row's `<` and storage's `×`, which the dialog is in front of.
    } else if (screen === 'manage' && near(at, [504, 2112])) {
      screen = 'compact';
    } else if (screen === 'compact' && near(at, [97, 350])) {
      screen = 'storage';
    } else if (screen === 'storage' && near(at, [504, 2112])) {
      screen = 'map';
    } else if (screen === 'manage' && near(at, [161, 1795])) {
      screen = dropped ? 'manage' : 'rename';
    } else if (near(at, [924, 350])) {
      box = '';
    } else if (near(at, [600, 350])) {
      bar = box;
    } else if (near(at, [890, 474])) {
      screen = screen === 'compact' ? 'expanded' : 'compact';
    } else {
      throw new Error(`a tap at ${at.join(',')} missed on ${screen}`);
    }
  };

  const held = (at: readonly number[]) => {
    if (screen === 'expanded' && near(at, [157, 632])) {
      favourites.push({ query: recent, name: '' });
    } else if (screen === 'compact' && favourites.length === 1 && near(at, [619, 632])) {
      screen = 'manage';
    } else {
      throw new Error(`a hold at ${at.join(',')} missed on ${screen}`);
    }
  };

  const device = new Device({
    state: () => Promise.resolve('device'),
    shell: (args) => {
      const [command, what, ...rest] = args;

      if (command === 'input') {
        touches.push(args.join(' '));
      }

      if (what === 'tap') {
        tapped(rest.map(Number));
      } else if (what === 'swipe') {
        held(rest.map(Number));
      } else if (what === 'keyevent') {
        // Escape or backspaces. Any navigation key would take the phone out of touch mode, and can darken the game.
        expect(['67', '111']).toEqual(expect.arrayContaining([...new Set(rest)]));
        bar = rest[0] === '111' ? null : (bar as string).slice(0, -rest.length);
      } else if (what === 'text') {
        typed.push(rest.join(' '));
        bar += corrects(rest.join(' ').slice(1, -1).replaceAll('%s', ' '));
      }

      return Promise.resolve(
        new TextEncoder().encode(
          what === 'input_method' ? `mInputShown=${bar !== null}` : `mCurrentFocus=Window{81ff99a u0 ${front()}/.Main}`,
        ),
      );
    },
    screencap: undecoded,
  });

  device.screenshot = () =>
    Promise.resolve(
      screen === 'rename' && bar === null
        ? dialogDown(cancel)
        : capture(screen === 'compact' && favourites.length === 1 ? 'compact-2.png' : files[screen]),
    );

  const views = () =>
    Promise.resolve(
      bar === null
        ? fixture('unfocused.xml').toString()
        : fixture('focused.xml')
            .toString()
            .replace(/text="t07[^"]*"/, () => `text="${(bar as string).replaceAll('&', '&amp;')}"`),
    );

  // The name's box drops emoji where the search's keeps them, as the game's did on a Pixel 4 XL.
  const write = (text: string) => {
    touches.push(`write ${text}`);
    expect(bar).not.toBeNull();
    bar = screen === 'rename' ? text.replace(/[\u{10000}-\u{10FFFF}]/gu, '') : text;

    return Promise.resolve();
  };

  return { device, views, write, favourites, typed, showing: () => screen };
}

test.concurrent(
  'a search and a name no keyboard types are written to the bar instead, and one it types is typed',
  { timeout: 60_000 },
  async () => {
    const { device, views, write, favourites, typed } = saving();

    await phoneFavourites(device, { views, write }).save('flabébé & shiny', 'Fairy');

    expect(favourites).toEqual([{ query: 'flabébé & shiny', name: 'Fairy' }]);
    expect(typed).toEqual(["'Fairy'"]);
  },
);

// As Gboard once corrected a sent Apex.
const gboard = (text: string) => text.replace('ho-oh', 'no-one');

test.concurrent(
  "a search the phone's keyboard corrects is written over what it typed",
  { timeout: 60_000 },
  async () => {
    const { device, views, write, favourites, typed } = saving({ corrects: gboard });

    await phoneFavourites(device, { views, write }).save('lugia,ho-oh & shadow', 'Birds');

    expect(favourites).toEqual([{ query: 'lugia,ho-oh & shadow', name: 'Birds' }]);
    expect(typed).toEqual(["'lugia,ho-oh%s&%sshadow'", "'Birds'"]);
  },
);

test.concurrent.each([
  ['nothing can write it', undefined],
  ['writing it fails', () => Promise.reject(new Error('NoSuchMethodException'))],
])('a search the keyboard corrects is refused, unsaved, where %s', { timeout: 60_000 }, async (_, write) => {
  const { device, views, favourites } = saving({ corrects: gboard });

  await expect(phoneFavourites(device, { views, write }).save('ho-oh', 'Birds')).rejects.toThrow(
    'ho-oh was not saved: the phone\'s keyboard typed "no-one" for "ho-oh". Turn off its autocorrect and send again.',
  );
  expect(favourites).toEqual([]);
});

test.concurrent(
  'a search no keyboard types is refused, unsaved, where nothing can write it',
  { timeout: 60_000 },
  async () => {
    const { device, views, favourites } = saving();

    await expect(phoneFavourites(device, { views }).save('Zog%', 'Percent')).rejects.toThrow(
      "Zog% was not saved: the phone's keyboard can't type it. Leave it out and send again.",
    );
    expect(favourites).toEqual([]);
  },
);

test.concurrent.each([
  ['Nido♀ 🎉', 'Nido♀'],
  ['🎉', ''],
])('a search keeps its emoji and the name %s goes without', { timeout: 60_000 }, async (name, kept) => {
  const { device, views, write, favourites } = saving();

  await phoneFavourites(device, { views, write }).save('shiny🎉', name);

  expect(favourites).toEqual([{ query: 'shiny🎉', name: kept }]);
});

test.concurrent('a bar that keeps other text than was written stops the save', { timeout: 60_000 }, async () => {
  const { device, views, write, favourites } = saving();
  const folded = (text: string) => write(text.normalize('NFD').replaceAll('\u0301', ''));

  await expect(phoneFavourites(device, { views, write: folded }).save('flabébé', 'Fairy')).rejects.toThrow(
    'flabébé was not saved: the game\'s text box took "flabebe" for "flabébé". Leave it out and send again.',
  );
  expect(favourites).toEqual([]);
});

/** A phone that `stop` happens to as its keyboard is typing `at`, with `front` the app in front from then on. */
function stoppedAt(at: string, stop: () => void, front = GAME) {
  let app = GAME;

  return saving({
    front: () => app,
    corrects: (text) => {
      if (text === at) {
        app = front;
        stop();
      }

      return text;
    },
  });
}

const unplugged = () => {
  throw new Error(CLOSED);
};

test.concurrent.each([
  [
    'another app comes in front',
    () => stoppedAt('shiny', () => {}, DIALLER),
    'Pokémon GO is no longer in front, so nothing more was sent. Bring it back and send again.',
  ],
  [
    'the phone is unplugged',
    () => stoppedAt('shiny', unplugged),
    'the connection to the phone closed; is it still plugged in? Send again.',
  ],
  [
    'no keyboard comes up',
    () => ({ ...saving(), views: () => Promise.resolve(fixture('unfocused.xml').toString()) }),
    'the game raised no keyboard for its text box. Leave Pokémon GO on the map and send again.',
  ],
])('a send stopped before it saves, as %s, says why and what to do once', { timeout: 60_000 }, async (_, on, why) => {
  const { device, views, write, favourites } = on();
  const thrown = await phoneFavourites(device, { views, write })
    .save('shiny', 'Fairy')
    .catch((error: unknown) => error);

  expect(said(thrown)).toBe(`shiny was not saved: ${why}`);
  expect(favourites).toEqual([]);
});

test.concurrent.each([
  [
    'another app comes in front',
    () => stoppedAt('Fairy', () => {}, DIALLER),
    'Pokémon GO is no longer in front, so nothing more was sent.',
  ],
  [
    'the phone is unplugged',
    () => stoppedAt('Fairy', unplugged),
    'the connection to the phone closed; is it still plugged in?',
  ],
])('a send stopped before it names, as %s, says to name it by hand', { timeout: 60_000 }, async (_, on, why) => {
  const { device, views, write } = on();
  const thrown = await phoneFavourites(device, { views, write })
    .save('shiny', 'Fairy')
    .catch((error: unknown) => error);

  expect(thrown).toBeInstanceOf(Unnamed);
  expect(said(thrown)).toBe(
    `shiny was saved but not named Fairy: ${why} Sending again will not name it, so rename it in the game.`,
  );
});

/**
 * A name the box takes otherwise than it was sent stops the send with the dialog up, and a tap on Rename that the game
 * drops stops it with the Manage sheet up. Where the dialog's Cancel does not read, the walk back taps only what it
 * always does, which leaves the dialog there to be closed by hand.
 */
test.concurrent.each([
  ['closes the dialog on its way back to the map', {}, 'rename', 'map'],
  ['closes the Manage sheet on its way back to the map', { dropped: true }, 'manage', 'map'],
  ['taps nothing of the dialog where its Cancel does not read', { cancel: false }, 'rename', 'rename'],
] as const)('a send that cannot name a search %s', { timeout: 60_000 }, async (_, naming, stopped, left) => {
  const { device, views, write, favourites, showing } = saving(naming);
  const folded = (text: string) => write(text.normalize('NFD').replaceAll('\u0301', ''));
  const walk = phoneFavourites(device, { views, write: folded });

  const thrown = await walk.save('shiny', 'Fée').catch((error: unknown) => error);

  expect(thrown).toBeInstanceOf(Unnamed);
  expect(String(thrown)).toContain('shiny was saved but not named Fée');
  expect(showing()).toBe(stopped);

  await walk.close();
  expect(showing()).toBe(left);
  expect(favourites).toEqual([{ query: 'shiny', name: '' }]);
});

const NOT_IN_FRONT = /Pokémon GO is no longer in front, so nothing more was sent/;

/**
 * Another app comes in front as each touch of a save lands in turn, a tap, a key or the search being typed, and that
 * touch has to be the last, the walk back to the map after the send stops included.
 */
test.concurrent(
  'a save touches nothing more once another app is in front, whichever touch it comes at',
  { timeout: 60_000 },
  async () => {
    const save = async (on: ReturnType<typeof touching>) => {
      const { device, views, write } = saving({ ...on, corrects: gboard });
      const walk = phoneFavourites(device, { views, write });
      const thrown = await walk.save('ho-oh', 'Birds').catch((error: unknown) => error);

      return { walk, thrown };
    };

    const whole = touching();
    await save(whole);
    const { touches } = whole;

    // The search is typed and, the keyboard having corrected it, written over.
    expect(touches).toEqual(expect.arrayContaining(["input text 'ho-oh'", 'write ho-oh', "input text 'Birds'"]));

    await Promise.all(
      touches.map(async (_, last) => {
        const on = touching(last + 1);
        const { walk, thrown } = await save(on);

        await expect(walk.close()).rejects.toThrow(NOT_IN_FRONT);
        expect(on.touches).toEqual(touches.slice(0, last + 1));

        // After the last touch the save is done.
        if (last < touches.length - 1) {
          expect(said(thrown)).toMatch(NOT_IN_FRONT);
        }
      }),
    );
  },
);

test.concurrent('a dialog over the map is not closed with Back once another app is in front', async () => {
  const dialog = capture('dialog-power-up.png');
  const screens = { map: dialog, menu: dialog, storage: dialog, panel: dialog };
  const fronts = [GAME];
  const on = { touches: [] as string[], front: () => fronts.shift() ?? DIALLER };
  const { device } = game(screens, PIXEL_4_XL, on);

  await expect(phoneFavourites(device).read()).rejects.toThrow(NOT_IN_FRONT);
  expect(on.touches).toEqual([]);
});

/** A Pixel 4 XL whose search panel is `shown`, and what has touched it. */
function holding(shown: Image) {
  const [map, menu] = [capture(PIXEL_4_XL.files.map), capture(PIXEL_4_XL.files.menu)];
  const on = touching();

  return { ...game({ map, menu, storage: shown, panel: shown }, PIXEL_4_XL, on), ...on };
}

test.concurrent('a save with the game’s favourites full is refused before anything is typed', async () => {
  const { device, touches } = holding(capture('xl-compact-12.png'));

  await expect(phoneFavourites(device).save('shiny', 'Fairy')).rejects.toThrow(
    'the game holds 12 favourite searches, the most it keeps, so shiny was not saved. Remove one in the game and send again.',
  );
  expect(touches.filter((touch) => !touch.startsWith('input tap '))).toEqual(['input keyevent 111']);
});

test.concurrent('a list of favourites that runs past the foot of the screen is refused', async () => {
  const { width, height, data } = capture('xl-compact-12.png');

  // The header that ends the favourites, `Recommended`, painted over in white.
  const headless = Uint8Array.from(data).fill(255, 2440 * width * 4, 2550 * width * 4);
  const { device } = holding({ width, height, data: headless });

  await expect(phoneFavourites(device).read()).rejects.toThrow(
    "the favourite searches run past the foot of the screen, which Send to phone can't read",
  );
});

test('an unfolded phone, squatter than 16:9, is refused before a tap, even with storage already open', async () => {
  const storage = reshaped(capture('xl-compact-1.png'), 2208 / 1840, 'top');
  const { device, showing } = game({ map: storage, menu: storage, storage, panel: storage }, PIXEL_4_XL);
  const favourites = phoneFavourites(device);

  await expect(favourites.read()).rejects.toThrow(/taller screen than 1440x1728/);
  await favourites.close();
  expect(showing()).toBe('map');
});

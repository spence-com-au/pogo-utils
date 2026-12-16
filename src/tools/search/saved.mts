/**
 * The game's favourite searches, which the Search page's Send to phone adds its filters to. `sendSearches` decides
 * what to add and runs in the page alone; `phoneFavourites` is the game's side of it, walking Pokémon storage over a
 * `Device`, and the demo phone answers the same `Favourites` from a list it keeps in memory.
 *
 * **The full string comes from the input bar, not the tile.** A favourite's tile cuts its label short (`costume & …`)
 * and Unity draws it, so `uiautomator dump` sees none of the panel. Tapping a tile runs its search and puts it in the
 * box, though, and with the box focused the game raises Android's own input bar, an `EditText` the dump reads in full:
 * all 80 characters of `t07 & costume & !shiny & …` came back on `fixtures/focused.xml`. The same bar is how the walk
 * knows it reached the box at all.
 *
 * **The rest is read off the screen.** The panel's tiles are the one teal (`TILE`), and which of them are favourites is
 * told by the headers either side: `See More` or `See Less` above, and the next section's name below. `Favorite` and
 * `Recent` are no use as anchors, since PGSharp's overlay sits over them and OCR reads neither on the captures.
 */

import { KEY, type Device } from '../../core/adb.mts';
import { centre, findLine, fold, ocr, type Line } from '../../core/ocr.mts';
import { rgb, type Image } from '../../core/png.mts';
import { DEFAULTS, type Config, type Point } from '../inventory/config.mts';
import { laterOf, pokedexLines } from '../inventory/pokedex.mts';
import { settled } from '../inventory/scroll.mts';
import { buttonKept, dialogOpen, toFront } from '../inventory/screen.mts';

/** The game's favourite searches: every one's full string, and saving one more under a name or none. */
export interface Favourites {
  read(): Promise<string[]>;
  save(query: string, name: string | null): Promise<void>;
}

/** One search to send: the string the game is to run, and the name its tile is to show. */
export interface Outgoing {
  query: string;
  name: string | null;
}

/** What a send did: how many it added, how many the game already held, and whether it was cancelled partway. */
export interface Sent {
  added: number;
  already: number;
  cancelled: boolean;
}

/**
 * Saves each of `searches` the game does not already hold, in order, and nothing else: no favourite is removed or
 * renamed. `same` writes a string in the one form both sides are compared in, so `a&b` here is `a & b` there. The game
 * saves a duplicate without a word, which is why this reads first, and why two of `searches` writing alike save once.
 *
 * `signal` is looked at between saves, never during one, so a cancel leaves no search half-saved.
 */
export async function sendSearches(
  favourites: Favourites,
  searches: readonly Outgoing[],
  {
    same,
    progress,
    signal,
  }: { same: (query: string) => string; progress?: (done: number, of: number) => void; signal?: AbortSignal },
): Promise<Sent> {
  const held = new Set((await favourites.read()).map(same));
  const toSave = searches.filter(({ query }) => {
    const key = same(query);
    const fresh = !held.has(key);

    held.add(key);

    return fresh;
  });

  const sent: Sent = { added: 0, already: searches.length - toSave.length, cancelled: false };

  for (const { query, name } of toSave) {
    if (signal?.aborted) {
      return { ...sent, cancelled: true };
    }

    progress?.(sent.added, toSave.length);
    await favourites.save(query, name);
    sent.added++;
  }

  return sent;
}

/** The teal every search tile is drawn in, favourite or recent, sampled flat across `fixtures/compact-5.png`. */
const TILE: readonly [number, number, number] = [50, 142, 148];

/** How far a channel may stray from `TILE` and still be a tile's. */
const TILE_SLACK = 16;

/**
 * The narrowest run of teal across a row that is a tile rather than a glyph or an edge, as a fraction of the screen's
 * width: a tile is 170 of 1008 pixels across, and the teal letters of `See More` are a few pixels each.
 */
const TILE_WIDTH = 0.08;

const isTile = (image: Image, x: number, y: number) =>
  rgb(image, x, y).every((channel, i) => Math.abs(channel - (TILE[i] as number)) <= TILE_SLACK);

/**
 * The centres of the search tiles between `top` and `bottom`, in rows from the top and left to right within a row, the
 * order the game lays them out in. A row's runs of teal at least `TILE_WIDTH` long are stacked down the screen, one
 * stack a tile, its middle the tile's. A stack bridges a gap as tall as a tile is wide, since the rows through the
 * white magnifier drawn on each one break its teal into runs too short to count.
 */
export function tilesIn(image: Image, top: number, bottom: number): Point[] {
  const minimum = image.width * TILE_WIDTH;
  const stacks: { x: number; first: number; last: number }[] = [];

  for (let y = Math.max(0, Math.round(top)); y < Math.min(image.height, Math.round(bottom)); y += 2) {
    const runs: number[] = [];
    let start = -1;

    for (let x = 0; x <= image.width; x++) {
      const teal = x < image.width && isTile(image, x, y);

      if (teal && start < 0) {
        start = x;
      } else if (!teal && start >= 0) {
        if (x - start >= minimum) {
          runs.push((start + x) / 2);
        }

        start = -1;
      }
    }

    for (const x of runs) {
      const stack = stacks.find((one) => one.last >= y - minimum && Math.abs(one.x - x) < minimum);

      if (stack) {
        stack.last = y;
      } else {
        stacks.push({ x, first: y, last: y });
      }
    }
  }

  return stacks
    .filter(({ first, last }) => last - first >= minimum / 2)
    .map(({ x, first, last }): Point => [x, (first + last) / 2])
    .sort(([ax, ay], [bx, by]) => (Math.abs(ay - by) < minimum ? ax - bx : ay - by));
}

/** The panel under the focused search box: which of its two views is up, its See More or See Less, and its tiles. */
export interface Panel {
  view: 'compact' | 'expanded';
  toggle: Line;

  /**
   * The search tiles of its first section, in the game's order: the favourites, oldest first, in the compact view, and
   * the recent searches, newest first, in the expanded one.
   */
  tiles: Point[];

  /** Whether the section runs on past the foot of the screen, its next header not in sight. */
  overflows: boolean;
}

/**
 * The header that ends the first section: `Recommended` after the favourites in the compact view, `Special` after the
 * recent searches in the expanded one.
 */
const NEXT_SECTION = /^(recommended|special)$/;

/**
 * Where the panel's close button starts, as a fraction of the screen's height: the foot of what a section with no
 * header after it can reach.
 */
const PANEL_FOOT = 0.9;

/** The panel as `lines` and `image` show it, or null where they show no panel. */
export function panelOf(lines: readonly Line[], image: Image): Panel | null {
  const toggle = findLine(lines, /^see (more|less)$/);

  if (toggle === undefined) {
    return null;
  }

  const next = lines.find((line) => line.top > toggle.top && NEXT_SECTION.test(fold(line.text)));
  const bottom = next?.top ?? image.height * PANEL_FOOT;

  return {
    view: fold(toggle.text).endsWith('more') ? 'compact' : 'expanded',
    toggle,
    tiles: tilesIn(image, toggle.top + toggle.height, bottom),
    overflows: next === undefined,
  };
}

const ESCAPES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** XML's escapes undone, named and numbered. */
const unescaped = (text: string) =>
  text.replace(
    /&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
    (_, name: string) =>
      ESCAPES[name] ?? String.fromCodePoint(name[1] === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))),
  );

/** Each view's `<node …>` in a `uiautomator dump`, its attributes by name. */
const nodesOf = (xml: string) =>
  [...xml.matchAll(/<node\b([^>]*)>/g)].map(
    ([, attributes = '']) =>
      new Map(
        [...attributes.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key = '', value = '']) => [key, unescaped(value)]),
      ),
  );

/** The input bar the game raises over the keyboard for its focused text box, as the dump shows it. */
export interface Bar {
  text: string;

  /** The middle of the bar's OK button, which submits what it holds. */
  ok: Point;
}

/** The game's input bar in `xml`, or null where none is up. */
export function barOf(xml: string, pkg: string): Bar | null {
  const ours = nodesOf(xml).filter((node) => node.get('package') === pkg);
  const field = ours.find((node) => node.get('class') === 'android.widget.EditText');
  const button = ours.find((node) => node.get('class') === 'android.widget.Button' && node.get('text') === 'OK');
  const [, left, top, right, bottom] = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(button?.get('bounds') ?? '') ?? [];

  if (field === undefined || bottom === undefined) {
    return null;
  }

  return {
    text: field.get('text') ?? '',
    ok: [(Number(left) + Number(right)) / 2, (Number(top) + Number(bottom)) / 2],
  };
}

/**
 * Where the walk taps with nothing on the screen to find the control by, as fractions of the screen's width and height
 * on the Pixel 8 Pro's 1008x2244 it was measured on. Storage's search box, the `×` that clears it and the `<` that
 * shuts its panel sit in the bar at the top whatever the panel below shows; the `×` at the foot closes storage.
 */
const AT = {
  box: [0.595, 0.157],
  clear: [0.917, 0.156],
  back: [0.096, 0.157],
  close: [0.5, 0.94],
} as const satisfies Record<string, Point>;

/**
 * How far below a label to tap, as fractions of the screen's height. The main menu's POKÉMON button is under a label
 * OCR does not read, so it is found from POKÉDEX's, which does, straight above it; the rename dialog's box and OK are
 * found from its title, its OK being white on a pale green pill that reads as nothing.
 */
const BELOW = { pokemon: 0.277, nameBox: 0.0624, nameOk: 0.153 } as const;

/** How long a tile is held to save it or to open its sheet: the toast came about a second into a 1.5s hold. */
const HOLD_MS = 1500;

/** How long each tap is given to land before the next, the game animating every one. */
const STEP_MS = 1200;

/** Android's Escape, which drops the keyboard and its input bar and leaves the panel beneath them up. */
const ESCAPE = 111;

/** How many backspaces clear the input bar, which a search may fill with hundreds of characters. */
const CLEAR_KEYS = 400;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The game's favourites, read and added to by walking Pokémon storage: from the map through the main menu to the
 * search box, its panel and the tiles in it. Every tap first checks that the game is still in front, so a notification
 * or another app coming forward stops the walk instead of taking its taps.
 *
 * It ends back on the map, by `close`.
 */
export function phoneFavourites(
  device: Device,
  config: Pick<Config, 'package' | 'user'> = DEFAULTS,
  say: (message: string) => void = () => {},
): Favourites & { close(): Promise<void> } {
  let size: readonly [number, number] = [0, 0];

  const inFront = async () => {
    if ((await device.focused())?.package !== config.package) {
      throw new Error('Pokémon GO is no longer in front, so nothing more was sent. Bring it back and send again.');
    }
  };

  const at = ([x, y]: readonly [number, number]): Point => [x * size[0], y * size[1]];

  const tap = async (point: Point) => {
    await inFront();
    await device.tap(point);
    await sleep(STEP_MS);
  };

  const hold = async (point: Point) => {
    await inFront();
    await device.swipe(point, point, HOLD_MS);
    await sleep(STEP_MS);
  };

  const look = async () => {
    const image = await settled(device);

    size = [image.width, image.height];

    return { image, lines: await ocr(image) };
  };

  const bar = async () => barOf(await device.views(), config.package);

  /**
   * Types `text` into the input bar in place of whatever it holds, and submits it once the bar holds exactly that.
   * `input text` goes through the phone's keyboard, whose autocorrect once made a sent Apex `lugia,no-one & …`, so
   * what landed is read back rather than trusted, and a send stops rather than save what was not asked for.
   */
  const enter = async (text: string) => {
    const before = await bar();

    if (before === null) {
      throw new Error('the game raised no keyboard for its search box');
    }

    // Typed twice at most: the correction came and went between runs of the same walk, so a second go mostly lands.
    for (let attempt = 0; ; attempt++) {
      await inFront();
      await device.key(KEY.MOVE_END, ...Array<number>(CLEAR_KEYS).fill(KEY.DEL));
      await device.type(text);

      if (attempt === 1 || (await bar())?.text === text) {
        break;
      }
    }

    await typed(text);
    await tap(before.ok);
  };

  /** Fails unless the input bar, or the search box reopened on it, holds `text`. */
  const typed = async (text: string) => {
    const got = (await bar())?.text;

    if (got !== text) {
      throw new Error(
        `the phone's keyboard typed ${JSON.stringify(got ?? '')} for ${JSON.stringify(text)}; turn off its autocorrect`,
      );
    }
  };

  /** Names the favourite whose tile is at `tile`, through its Manage sheet's Rename. */
  const rename = async (tile: Point, name: string) => {
    await hold(tile);

    const offered = findLine((await look()).lines, /^rename$/);

    if (offered === undefined) {
      throw new Error('the game offered no Rename');
    }

    await tap(centre(offered));

    const title = findLine((await look()).lines, /^set search name$/);

    if (title === undefined) {
      throw new Error('the game did not ask for a name');
    }

    const [x, y] = centre(title);

    await tap([x, y + BELOW.nameBox * size[1]]);
    await enter(name);
    await tap([x, y + BELOW.nameOk * size[1]]);
  };

  /** Gets to storage with its search box focused, from the map or from storage itself. */
  let reached = false;

  const reach = async () => {
    if (reached) {
      return;
    }

    await toFront(device, { ...config, waits: DEFAULTS.waits }, say);

    // As the Pokédex walk's `toList` gets to the Pokédex: each tap made only on a screen known to be what it is for,
    // since the main menu's Poké Ball is where a walking avatar can carry a stop, and a pop-up over the map takes the
    // tap and does nothing with it.
    for (let attempt = 0; attempt < 6; attempt++) {
      const { image, lines } = await look();

      if (findLine(lines, /^eggs$/) !== undefined) {
        reached = true;

        return;
      }

      const menu = findLine(lines, /^pokedex$/);

      if (menu !== undefined) {
        const [x, y] = centre(menu);

        await tap([x, y + BELOW.pokemon * size[1]]);
        continue;
      }

      const later = laterOf(await pokedexLines(image));

      if (later !== undefined) {
        say('a pop-up was over the map; putting it off with its LATER');
        await tap(centre(later));
        continue;
      }

      if (dialogOpen(lines, image)) {
        say('a dialog was open; closing it with Back');
        await inFront();
        await device.key(KEY.BACK);
        await sleep(STEP_MS);
        continue;
      }

      const button = at(DEFAULTS.taps.mainMenu);

      await tap(button);

      const after = await device.screenshot();

      // Tried again only where the button is drawn as it was, which is what a dropped tap leaves. A tap that opened
      // something else, as the stop under the Poké Ball, leaves a screen whose controls nothing here knows.
      if (findLine(await ocr(after), /^pokedex$/) === undefined && !buttonKept(image, after, DEFAULTS.taps.mainMenu)) {
        throw new Error('the main menu did not open. Leave Pokémon GO on the map and send again.');
      }
    }

    throw new Error('Pokémon storage did not open. Leave Pokémon GO on the map and send again.');
  };

  /** The panel in `view`, opened from an empty search box. */
  const panel = async (view: Panel['view']): Promise<Panel> => {
    await reach();
    await tap(at(AT.clear));
    await tap(at(AT.box));

    if ((await bar()) === null) {
      throw new Error('the storage search box did not open. Leave Pokémon GO on the map and send again.');
    }

    await device.key(ESCAPE);
    await sleep(STEP_MS);

    let { image, lines } = await look();
    let found = panelOf(lines, image);

    if (found !== null && found.view !== view) {
      await tap(centre(found.toggle));
      ({ image, lines } = await look());
      found = panelOf(lines, image);
    }

    if (found?.view !== view) {
      throw new Error('the search panel did not show its favourites');
    }

    return found;
  };

  /** The favourites' tiles, refusing a list that runs past the screen, whose tiles below it the walk cannot reach. */
  const favourites = async () => {
    const found = await panel('compact');

    if (found.overflows) {
      throw new Error('the game holds more favourite searches than fit on one screen, which this cannot read yet');
    }

    return found.tiles;
  };

  return {
    async read() {
      const count = (await favourites()).length;
      const queries: string[] = [];

      for (let i = 0; i < count; i++) {
        const tiles = await favourites();
        const tile = tiles[i];

        if (tiles.length !== count || tile === undefined) {
          throw new Error('the favourite searches changed while they were being read');
        }

        await tap(tile);
        await tap(at(AT.box));

        const read = await bar();

        if (read === null) {
          throw new Error('a favourite search could not be read back');
        }

        queries.push(read.text);
        await device.key(ESCAPE);
        await sleep(STEP_MS);
      }

      return queries;
    },

    async save(query, name) {
      const before = (await favourites()).length;

      await tap(at(AT.clear));
      await tap(at(AT.box));

      try {
        await enter(query);

        // What the box ran is what Recent keeps, so it is read back once more before it is saved.
        await tap(at(AT.box));
        await typed(query);
      } catch (error) {
        throw new Error(`${query} was not saved: ${(error as Error).message}, and send again`, { cause: error });
      }

      const [recent] = (await panel('expanded')).tiles;

      if (recent === undefined) {
        throw new Error(`the game did not list ${query} among its recent searches`);
      }

      await hold(recent);

      // Read without `favourites`' refusal of a list past the screen, which this save may have just made it. The list
      // fit before, so one more tile in sight is the new one, last, however far the section now runs.
      const after = await panel('compact');
      const saved = after.tiles.length === before + 1 ? after.tiles.at(-1) : undefined;

      if (saved === undefined && after.overflows) {
        if (name === null) {
          return;
        }

        throw new Error(
          `${query} was saved but not named ${name}: its tile is past the foot of the screen. Rename it in the game. ` +
            'The game now holds more favourite searches than fit on one screen, which Send to phone cannot read yet.',
        );
      }

      if (saved === undefined) {
        throw new Error(`the game did not save ${query}`);
      }

      if (name !== null) {
        await rename(saved, name).catch((error: unknown) => {
          // Saved by now, and a send skips a search the game holds, so sending again would not name it.
          throw new Error(
            `${query} was saved but not named ${name}: ${(error as Error).message}. Sending again will not name it, ` +
              'so rename it in the game.',
            { cause: error },
          );
        });
      }
    },

    async close() {
      if (!reached) {
        return;
      }

      await device.key(ESCAPE);
      await sleep(STEP_MS);
      await tap(at(AT.back));
      await tap(at(AT.close));
    },
  };
}

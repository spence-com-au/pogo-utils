/**
 * The game's favourite searches, which the Search page's Send to phone adds its filters to. `src/search/send.ts`
 * decides what to add; `phoneFavourites` is the game's side of it, walking Pokémon storage over a `Device`, and the
 * demo phone answers the same `Favourites` from a list it keeps in memory.
 *
 * **The full string comes from the input bar, not the tile.** A favourite's tile cuts its label short (`costume & …`)
 * and Unity draws it, so `uiautomator dump` sees none of the panel. Tapping a tile runs its search and puts it in the
 * box, though, and with the box focused the game raises Android's own input bar, an `EditText` the dump reads in full:
 * all 80 characters of `t07 & costume & !shiny & …` came back on `fixtures/focused.xml`. The dump takes 2.1s, so the
 * page reads the bar with `Views.dex` instead, in 0.3s, and where the walk only needs to know it reached the box, it
 * asks whether the keyboard is up.
 *
 * **The rest is read off the screen.** The panel's tiles are the one teal (`TEAL`), and which of them are favourites is
 * told by the headers either side: `See More` or `See Less` above, and the next section's name below. The section's
 * own header is no anchor, since PGSharp's overlay can sit over it and OCR reads no `Favorite` on the Pixel 8 Pro's
 * captures. Only a `Recent` read where nothing covers it is used, to tell a compact view with no favourites.
 */

import { KEY, typeable, type Device } from '../../core/adb.mts';
import { said } from '../../errors.ts';
import { centre, findLine, fold, ocr, type Line } from '../../core/ocr.mts';
import { chroma, rgb, type Image } from '../../core/png.mts';
import { BOTTOM, down, place, type Size } from '../battle/layout.mts';
import { DEFAULTS, tapOn, type Config, type Point } from '../inventory/config.mts';
import { pokedexLines } from '../inventory/pokedex.mts';
import { settled } from '../inventory/scroll.mts';
import { toFront, towardsMenu } from '../inventory/screen.mts';
import { MOST_FAVOURITES } from './most-favourites.mts';

/**
 * The game's favourite searches: every one's full string, and saving one more under a name. A read takes seconds a
 * favourite on a phone, so it looks at `signal` between them and throws once it is aborted.
 */
export interface Favourites {
  read(signal?: AbortSignal): Promise<string[]>;
  save(query: string, name: string): Promise<void>;
}

/**
 * The teal every search tile is drawn in, favourite or recent, as ranges of hue, saturation and brightness rather than
 * one colour, since a phone's screenshots may be in sRGB or in Display P3: flat at 50,142,148 on a Pixel 8 Pro in
 * `fixtures/compact-5.png`, and 77,140,147 on a Pixel 4 XL in `fixtures/xl-compact-12.png`, which is that sRGB colour
 * written in P3. The Pixel 8 Pro sometimes draws the whole game 12% darker, at 44,125,130 in
 * `fixtures/expanded-dimmed.png`. All three are a hue of 183° to 186°.
 */
const TEAL = { hue: [175, 195], saturation: [0.4, 0.75], brightness: [110, 170] } as const;

/**
 * The narrowest run of teal across a row that is a tile rather than a glyph or an edge, as a fraction of the screen's
 * width: a tile is 170 of 1008 pixels across, and the teal letters of `See More` are a few pixels each.
 */
const TILE_WIDTH = 0.08;

/** How wide and tall a tile is, as a fraction of the screen's width: 170 of 1008 pixels on a Pixel 8 Pro. */
const TILE_SIZE = 0.17;

const within = (value: number, [least, most]: readonly [number, number]) => value >= least && value <= most;

const isTile = (image: Image, x: number, y: number) => {
  const [r, g, b] = rgb(image, x, y);
  const most = Math.max(r, g, b);
  const spread = chroma(r, g, b);

  // Teal's greatest channel is green or blue, so its hue is 180° plus or minus how far they differ.
  const hue = spread === 0 || r === most ? 0 : 180 + (60 * (b - g)) / spread;

  return within(hue, TEAL.hue) && within(spread / most, TEAL.saturation) && within(most, TEAL.brightness);
};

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
 * recent searches in the expanded one. A favourite's label can read the same, as Send to phone's `Special moves` is
 * named `Special`, but a label sits under its tile, inside a tile's size of its middle, and a header a row clear of
 * any.
 *
 * Each is known by its last letters, since PGSharp's sidebar can cover its first: `Recommended` read as `ecommended` on
 * a Pixel 4 XL, and painted over further along reads as `ommended` or `Dmmended`. One word and no more, so that two
 * labels read as one line are no header.
 */
const NEXT_SECTION = /^[a-z]*(mended|cial)$/;

/**
 * Where the panel's close button starts, in widths from the foot of the screen: the foot of what a section with no
 * header after it can reach.
 */
const PANEL_FOOT = -0.2;

/** The panel as `lines` and `image` show it, or null where they show no panel. */
export function panelOf(lines: readonly Line[], image: Image): Panel | null {
  const toggle = findLine(lines, /^see (more|less)$/);

  if (toggle === undefined) {
    return null;
  }

  const foot = down(PANEL_FOOT, BOTTOM, image) * image.height;
  const tiles = tilesIn(image, toggle.top + toggle.height, foot);
  const size = image.width * TILE_SIZE;

  const labels = (line: Line) => {
    const [x] = centre(line);

    return tiles.some(([tx, ty]) => Math.abs(x - tx) < size / 2 && line.top > ty && line.top - ty < size);
  };

  const view = fold(toggle.text).endsWith('more') ? 'compact' : 'expanded';
  const next = lines.find((line) => line.top > toggle.top && NEXT_SECTION.test(fold(line.text)) && !labels(line));
  const bottom = next?.top ?? foot;

  // With no favourites the compact view shows the recent searches in their place, under `Recent`, as on
  // `fixtures/xl-compact-0.png`. OCR reads that header where nothing covers it; where PGSharp's overlay does, a panel
  // with no favourites reads as one holding the recent searches.
  const recent = lines.some((line) => fold(line.text) === 'recent' && Math.abs(line.top - toggle.top) < toggle.height);

  return {
    view,
    toggle,
    tiles: view === 'compact' && recent ? [] : tiles.filter(([, y]) => y < bottom),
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

  /** The bar's top edge, above which the panel under the box is still in sight. */
  top: number;
}

/** A view's `[left, top, right, bottom]`, from its dump's `bounds="[l,t][r,b]"`. */
const boundsOf = (node: ReadonlyMap<string, string> | undefined) =>
  /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/
    .exec(node?.get('bounds') ?? '')
    ?.slice(1)
    .map(Number);

/** The game's input bar in `xml`, or null where none is up. */
export function barOf(xml: string, pkg: string): Bar | null {
  const ours = nodesOf(xml).filter((node) => node.get('package') === pkg);
  const field = ours.find((node) => node.get('class') === 'android.widget.EditText');
  const button = ours.find((node) => node.get('class') === 'android.widget.Button' && node.get('text') === 'OK');
  const [, fieldTop] = boundsOf(field) ?? [];
  const [left = 0, top = 0, right = 0, bottom] = boundsOf(button) ?? [];

  if (field === undefined || fieldTop === undefined || bottom === undefined) {
    return null;
  }

  return { text: field.get('text') ?? '', ok: [(left + right) / 2, (top + bottom) / 2], top: fieldTop };
}

/** The most a favourite's name holds: the game's Set Search Name box takes no 13th character. */
const NAME_LENGTH = 12;

/**
 * `name` as the game can hold it: whole where it fits, else cut at the last word that does, `Safe to transfer` named
 * `Safe to`, and cut short only where its first word is too long by itself.
 *
 * Emoji go first, since the Set Search Name box drops every character past U+FFFF: `Ab😀cd` came back from it as
 * `Abcd` on a Pixel 4 XL, where `A★B` and `flabébé` came back whole. So do the invisible joiners an emoji is built
 * with. A name that is all emoji leaves none.
 */
export function fitName(name: string): string {
  const kept = name
    .replace(/[\u{10000}-\u{10FFFF}]|\u200D|\uFE0F/gu, '')
    .replace(/ {2,}/g, ' ')
    .trim();

  if (kept.length <= NAME_LENGTH) {
    return kept;
  }

  const cut = kept.slice(0, NAME_LENGTH + 1).lastIndexOf(' ');

  return kept.slice(0, cut > 0 ? cut : NAME_LENGTH).trimEnd();
}

/**
 * `text` cut so that each piece ends on a word: `lugia`, `,ho`, `-oh`, ` & shadow`. The phone's keyboard corrects a
 * word as the space, `&` or `-` after it is typed, as it once made `ho-oh` `no-one`, so the walk types these from the
 * last, each at the start of what is there: no piece is ever typed behind a word.
 */
export function pieces(text: string): string[] {
  return text.match(/[^a-z\d]*[a-z\d]+|[^a-z\d]+$/gi) ?? [];
}

/**
 * The `×` that closes storage, tapped with nothing on the screen to find it by, as `layout.mts` places a piece on a
 * screen of any shape: a fraction of the width across, and widths from the foot of the screen.
 */
const CLOSE: Point = [0.5, -0.131];

/** Across the search row, as fractions of the width: the box, the `×` that clears it and the `<` that shuts it. */
const SEARCH_ROW = { box: 0.595, clear: 0.917, back: 0.096 } as const;

/**
 * How far below a label to tap, in widths. The main menu's POKÉMON button is under a label OCR does not always read, so
 * it is found from POKÉDEX's, which it does, straight above. The search row is found from storage's EGGS tab, since how
 * far down the screen the two sit is not even the same on one phone: EGGS is 0.146 widths down a Pixel 8 Pro in
 * `fixtures/compact-5.png` and 0.125 in `../inventory/fixtures/storage/grid.png`, with the row 0.2 below it in both, as
 * on a Pixel 4 XL. The rename dialog's box and OK are found from its title, its OK being white on a pale green pill
 * that reads as nothing.
 */
const BELOW = { pokemon: 0.617, search: 0.2, nameBox: 0.146, nameOk: 0.345 } as const;

/**
 * The squattest screen the walk takes, as height over width: 16:9, on which `MOST_FAVOURITES` still fit with the header
 * after them in sight, its foot 1.755 widths down `fixtures/xl-compact-12.png`. Every phone is that tall held upright.
 * An unfolded one or a tablet is not, and is refused before the first tap.
 */
const SQUATTEST = 1.77;

/** How long a tile is held to save it or to open its sheet: the toast came about a second into a 1.5s hold. */
const HOLD_MS = 1500;

/**
 * How long each tap is given to land before the next. Short, because what follows a tap waits on the game itself: a
 * look until the screen stops moving, and the input bar's dump until the window is idle. A read of eight favourites on
 * a Pixel 8 Pro took 86s at this against 131s at 1200.
 */
const STEP_MS = 400;

/** How long the search box is given to raise the keyboard after a tap, and how often it is asked meanwhile. */
const KEYBOARD_WAIT_MS = 2000;
const KEYBOARD_POLL_MS = 250;

/** Android's Escape, which drops the keyboard and its input bar and leaves the panel beneath them up. */
const ESCAPE = 111;

/**
 * How many backspaces past what the input bar was read to hold clear it, for whatever lands between the read and the
 * clear. A backspace on an empty bar does nothing, so the margin costs nothing.
 */
const CLEAR_MARGIN = 50;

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
  {
    config = DEFAULTS,
    say = () => {},
    views,
    write,
  }: {
    config?: Pick<Config, 'package' | 'user'>;
    say?: (message: string) => void;

    /** The views of the window in front, as `Views.dex` reads them, in place of the slower `uiautomator dump`. */
    views?: () => Promise<string>;

    /**
     * Puts text in the box that has focus, whatever characters it holds, as `Views.dex` does. Without it a search or
     * a name that `input text` cannot type is refused.
     */
    write?: (text: string) => Promise<void>;
  } = {},
): Favourites & { close(): Promise<void> } {
  let screen: Size = { width: 0, height: 0 };

  // How far down storage's search row is, in pixels, from the last screen to show EGGS: undefined until storage is up.
  let row: number | undefined;

  // Whether a favourite is being named, its Manage sheet or its dialog in front of the panel, as a rename that fails
  // leaves them.
  let naming = false;

  // Back to `uiautomator dump` for the rest of the walk once `views` fails, as it would on a phone whose Android the
  // dex's reflection does not fit: slower, but the send goes on.
  let reader = views;

  const viewsNow = async () => {
    if (reader !== undefined) {
      try {
        return await reader();
      } catch (error) {
        say(`Reading the screen with uiautomator instead: ${said(error)}`);
        reader = undefined;
      }
    }

    return device.views();
  };

  const inFront = async () => {
    if ((await device.focused())?.package !== config.package) {
      throw new Error('Pokémon GO is no longer in front, so nothing more was sent. Bring it back and send again.');
    }
  };

  /** The point `widths` of the screen's width straight below the middle of `line`. */
  const below = (line: Line, widths: number): Point => {
    const [x, y] = centre(line);

    return [x, y + widths * screen.width];
  };

  /** The point `x` across storage's search row. */
  const inRow = (x: number): Point => {
    if (row === undefined) {
      throw new Error('Pokémon storage is not open');
    }

    return [x * screen.width, row];
  };

  /** Taps `point`, then gives it `STEP_MS` to land, or `wait` where what comes next waits on the game itself. */
  const tap = async (point: Point, wait = STEP_MS) => {
    await inFront();
    await device.tap(point);
    await sleep(wait);
  };

  const hold = async (point: Point) => {
    await inFront();
    await device.swipe(point, point, HOLD_MS);
    await sleep(STEP_MS);
  };

  /**
   * The screen and what OCR reads off it, once it has stopped moving unless `settle` is false. One squatter than
   * `SQUATTEST` is refused before `row` is known, so that `close` taps nothing on it either.
   */
  const look = async (settle = true) => {
    const image = settle ? await settled(device) : await device.screenshot();

    if (image.height / image.width < SQUATTEST) {
      throw new Error(
        `Send to phone needs a taller screen than ${image.width}x${image.height} to see every favourite, so ` +
          'nothing more was sent. Hold it upright, folded if it folds, and send again.',
      );
    }

    const lines = await ocr(image);
    const eggs = findLine(lines, /^eggs$/);

    screen = { width: image.width, height: image.height };

    if (eggs !== undefined) {
      [, row] = below(eggs, BELOW.search);
    }

    return { image, lines };
  };

  const bar = async () => barOf(await viewsNow(), config.package);

  /**
   * Waits for the search box just tapped to raise the keyboard, asking again for a while, since a slower phone raises
   * it later than a Pixel 8 Pro, and throws where it never does.
   */
  const raised = async () => {
    for (let waited = 0; !(await device.keyboard()); waited += KEYBOARD_POLL_MS) {
      if (waited >= KEYBOARD_WAIT_MS) {
        throw new Error('the storage search box did not open. Leave Pokémon GO on the map and send again.');
      }

      await sleep(KEYBOARD_POLL_MS);
    }
  };

  /**
   * The input bar of the box just tapped, read again until it is up, since it comes up with the keyboard and a slower
   * phone raises that later than a Pixel 8 Pro. Throws `refusal` where it never does.
   */
  const raisedBar = async (refusal: string): Promise<Bar> => {
    const deadline = Date.now() + KEYBOARD_WAIT_MS;

    for (;;) {
      const read = await bar();

      if (read !== null) {
        return read;
      }

      if (Date.now() >= deadline) {
        throw new Error(refusal);
      }

      await sleep(KEYBOARD_POLL_MS);
    }
  };

  /**
   * Types `text` into the input bar in place of whatever it holds, and submits it once the bar holds exactly that.
   * `input text` goes through the phone's keyboard, whose autocorrect once made a sent Apex `lugia,no-one & …`, so
   * what landed is read back rather than trusted, and a send stops rather than save what was not asked for. Text it
   * cannot type, as the é in `flabébé`, is put in the bar by `write` instead, and read back the same way.
   */
  const enter = async (text: string) => {
    const before = await raisedBar('the game raised no keyboard for its search box');

    // Typed twice at most, the second time back to front. Each clear is as long as what the bar holds, which before
    // a second go is a whole search, Legacy moves' 600 and more.
    let held = before.text;

    for (let attempt = 0; ; attempt++) {
      await inFront();
      await device.key(KEY.MOVE_END, ...Array<number>(held.length + CLEAR_MARGIN).fill(KEY.DEL));

      if (write !== undefined && !typeable(text)) {
        await write(text);
      } else if (attempt === 0) {
        await device.type(text);
      } else {
        await backwards(text);
      }

      held = (await bar())?.text ?? '';

      if (attempt === 1 || held === text) {
        break;
      }
    }

    mistyped(held, text);
    await tap(before.ok);
  };

  /** Types `text` a piece at a time from its end, each piece at the start of the bar, so its keyboard corrects none. */
  const backwards = async (text: string) => {
    for (const [index, piece] of pieces(text).reverse().entries()) {
      if (index > 0) {
        await device.key(KEY.MOVE_HOME);
      }

      await device.type(piece);
    }
  };

  /** Fails unless `got`, what the input bar was read to hold, is `text`. */
  const mistyped = (got: string, text: string) => {
    if (got !== text) {
      throw new Error(
        typeable(text)
          ? `the phone's keyboard typed ${JSON.stringify(got)} for ${JSON.stringify(text)}; turn off its autocorrect`
          : `the game's text box took ${JSON.stringify(got)} for ${JSON.stringify(text)}`,
      );
    }
  };

  /** Names the favourite whose tile is at `tile`, through its Manage sheet's Rename. */
  const rename = async (tile: Point, name: string) => {
    naming = true;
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

    await tap(below(title, BELOW.nameBox));
    await enter(name);
    await tap(below(title, BELOW.nameOk));
    naming = false;
  };

  /** Taps the `×` at the foot of the screen, which closes storage, or the Manage sheet where that is open over it. */
  const shut = async () => {
    const [x, y] = place(CLOSE, BOTTOM, screen);

    await tap([x * screen.width, y * screen.height]);
  };

  /**
   * Shuts what a rename that failed left in front of the panel, the keyboard being down: the dialog by its Cancel, and
   * the Manage sheet where that is open once the dialog has gone. No capture shows the dialog with the keyboard down,
   * so its Cancel is found by its word alone, and nothing is tapped for it where that does not read.
   */
  const giveUpNaming = async () => {
    let { lines } = await look();
    const cancel = findLine(lines, /^cancel$/);

    if (cancel !== undefined) {
      await tap(centre(cancel));
      ({ lines } = await look());
    }

    if (findLine(lines, /^manage favorite search$/) !== undefined) {
      await shut();
    }
  };

  /** Gets to storage with its search box focused, from the map or from storage itself. */
  const reach = async () => {
    if (row !== undefined) {
      return;
    }

    await toFront(device, { ...config, waits: DEFAULTS.waits }, say);

    // Six steps at most, as the Pokédex walk's `toList` takes, each tap made only on a screen known to be for it.
    for (let attempt = 0; attempt < 6; attempt++) {
      // The first look is one screenshot: nothing has been tapped yet for it to wait out, and the map a send usually
      // starts from moves of itself, so it never settles and pays for every attempt, 1.6s on a Pixel 8 Pro. A screen
      // caught changing costs no more than a step, each tap being looked at again once the screen has stopped.
      const { image, lines } = await look(attempt > 0);

      if (row !== undefined) {
        return;
      }

      const menu = findLine(lines, /^pokedex$/);

      if (menu !== undefined) {
        await tap(below(menu, BELOW.pokemon));
        continue;
      }

      // The menu is known by POKÉDEX where the Pokédex walk knows it by POKÉMON: OCR reads no POKÉMON off it on the
      // Pixel 8 Pro's `fixtures/menu.png`, where it reads POKÉDEX.
      await towardsMenu(device, image, lines, await pokedexLines(image), {
        mainMenu: tapOn(DEFAULTS.taps.mainMenu, image),
        isMenu: (read) => findLine(read, /^pokedex$/) !== undefined,
        tap,
        back: async () => {
          await inFront();
          await device.key(KEY.BACK);
          await sleep(STEP_MS);
        },
        say,
        refused: 'the main menu did not open. Leave Pokémon GO on the map and send again.',
      });
    }

    throw new Error('Pokémon storage did not open. Leave Pokémon GO on the map and send again.');
  };

  /** The panel in `view`, opened from an empty search box. */
  const panel = async (view: Panel['view']): Promise<Panel> => {
    await reach();
    await tap(inRow(SEARCH_ROW.clear));
    await tap(inRow(SEARCH_ROW.box), 0);

    // Escape with no keyboard to drop is Back, so it is pressed only once the box has raised one.
    await raised();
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

  /**
   * The favourites' tiles. All `MOST_FAVOURITES` fit on one screen of every phone `SQUATTEST` admits, two-line names
   * and all, so a list that runs past the screen is a layout this does not know, and refused rather than read in part.
   */
  const favourites = async () => {
    const found = await panel('compact');

    if (found.overflows) {
      throw new Error("the favourite searches run past the foot of the screen, which Send to phone can't read");
    }

    return found.tiles;
  };

  return {
    async read(signal) {
      let tiles = await favourites();
      const count = tiles.length;
      const queries: string[] = [];
      let last: Bar | null = null;

      const tileAt = (i: number) => {
        const tile = tiles[i];

        if (tiles.length !== count || tile === undefined) {
          throw new Error('the favourite searches changed while they were being read');
        }

        return tile;
      };

      /** The tiles looked at again the long way, back through an empty box with the keyboard down. */
      const again = async () => {
        await device.key(ESCAPE);
        await sleep(STEP_MS);
        tiles = await favourites();
      };

      /** What the favourite whose tile is at `tile` holds: its search run, and the box opened on it. */
      const readAt = async (tile: Point) => {
        await tap(tile);
        await tap(inRow(SEARCH_ROW.box), 0);

        return raisedBar('a favourite search could not be read back');
      };

      for (let i = 0; i < count; i++) {
        signal?.throwIfAborted();

        // With the box open the panel stays up above the keyboard, so a tile clear of the bar is tapped straight off
        // the last read, rather than the long way round; one the keyboard covers is reached the long way.
        if (last !== null && tileAt(i)[1] + (TILE_SIZE / 2) * screen.width > last.top) {
          await again();
        }

        let read = await readAt(tileAt(i));

        // A tap the phone dropped leaves the last search in the box, so a repeat is read again the long way before it
        // is believed: the game holds a duplicate as readily as any other search.
        if (last !== null && read.text === last.text) {
          await again();
          read = await readAt(tileAt(i));
        }

        queries.push(read.text);
        last = read;
      }

      if (last !== null) {
        await device.key(ESCAPE);
        await sleep(STEP_MS);
      }

      return queries;
    },

    async save(query, name) {
      const before = (await favourites()).length;

      if (before >= MOST_FAVOURITES) {
        throw new Error(
          `the game holds ${MOST_FAVOURITES} favourite searches, the most it keeps, so ${query} was not saved. ` +
            'Remove one in the game and send again.',
        );
      }

      await tap(inRow(SEARCH_ROW.clear));
      await tap(inRow(SEARCH_ROW.box), 0);

      try {
        await enter(query);

        // What the box ran is what Recent keeps, so it is read back once more before it is saved.
        await tap(inRow(SEARCH_ROW.box), 0);
        mistyped((await raisedBar('the game raised no keyboard for its search box')).text, query);
      } catch (error) {
        throw new Error(`${query} was not saved: ${(error as Error).message}, and send again`, { cause: error });
      }

      const [recent] = (await panel('expanded')).tiles;

      if (recent === undefined) {
        throw new Error(`the game did not list ${query} among its recent searches`);
      }

      await hold(recent);

      const after = await favourites();
      const saved = after.length === before + 1 ? after.at(-1) : undefined;

      if (saved === undefined) {
        throw new Error(`the game did not save ${query}`);
      }

      const fitted = fitName(name);

      // With no name the game shows the search in its place.
      if (fitted === '') {
        return;
      }

      await rename(saved, fitted).catch((error: unknown) => {
        // Saved by now, and a send skips a search the game holds, so sending again would not name it.
        throw new Error(
          `${query} was saved but not named ${name}: ${(error as Error).message}. Sending again will not name it, ` +
            'so rename it in the game.',
          { cause: error },
        );
      });
    },

    async close() {
      if (row === undefined) {
        return;
      }

      await device.key(ESCAPE);
      await sleep(STEP_MS);

      if (naming) {
        // The way back is tapped all the same where the screen cannot be read.
        await giveUpNaming().catch(() => undefined);
      }

      await tap(inRow(SEARCH_ROW.back));
      await shut();
    },
  };
}

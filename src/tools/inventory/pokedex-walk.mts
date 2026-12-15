/**
 * The walk through the game's Pokédex that `pnpm inventory dex` takes, entry by entry, and the check of what it read
 * against the counts the game prints. It runs in Node and in the browser alike, reaching the phone only through a
 * `Device` and a drag the caller makes, and the screen only through `pokedex.mts`.
 *
 * **One line a species**, and only for a species the walk reaches. A swipe from an entry skips every species not yet
 * seen — 0532 Timburr goes straight to 0534 Conkeldurr past an unseen Gurdurr — so there is no entry for one to be read
 * off, and a species with no line is one the game has never shown or does not have.
 *
 * **A form is read by selecting it.** The CAUGHT tab shows the categories of whichever form is selected, so each form
 * is tapped in turn and its tab read down to its foot. Getting back up to the form row is a swipe to the next entry
 * and back again, which reopens the entry at its top: dragging the entry down past its top closes it instead. A form
 * that is not registered cannot be selected — a tap on Paldean Tauros's silhouetted Combat Breed leaves the base form
 * showing — so its tile is all that says anything about it, and what it says is that it is not caught.
 */

import { KEY, type Device } from '../../core/adb.mts';
import { type Config, type Point } from './config.mts';
import { type Form, type GameData } from '../../core/game-master.mts';
import { centre, fold, ocr, type Line } from '../../core/ocr.mts';
import { difference, type Image } from '../../core/png.mts';
import {
  caughtFrame,
  caughtOn,
  CATEGORIES,
  CostumeReader,
  countsOn,
  dexOn,
  formBand,
  formLabelled,
  formsOn,
  framed,
  gendersOn,
  headerOf,
  iconIn,
  isEntry,
  labelsOf,
  laterOf,
  listLines,
  ownBeside,
  placedForm,
  pokedexLines,
  readsPerfect,
  regionsButtonOf,
  seeAllOf,
  silhouettesNamed,
  titleOf,
  type Box,
  type Candidate,
  type Category,
  type Costume,
  type FormTile,
  type Genders,
  type Look,
  type Named,
} from './pokedex.mts';
import { SCROLL_DRAG_MS, SCROLL_STRIP, settled, type Stillness } from './scroll.mts';
import { buttonKept, dialogOpen, isMainMenu, toFront } from './screen.mts';
import { GENERATIONS, regionIn, SUB_REGIONS, UNIDENTIFIED } from '../../pokemon/generations.ts';

/** One of an entry's forms: which it is, whether it is caught, and each category its CAUGHT tab draws a tile for. */
export type FormEntry = { form: Named; caught: boolean } & Partial<Record<Category, boolean>>;

/**
 * One species, as `pnpm inventory dex` writes it: its forms in the order the game draws them, its genders, and the
 * costumes it has registered by name. A category is a key only where the game draws its tile, `false` meaning the tile
 * is there and not registered; `caught` is the species', any form of it caught.
 */
export interface Entry {
  dex: number;
  species: string;
  caught: boolean;
  genders: Genders;
  forms: FormEntry[];
  costumes: Named[];
  notes: string[];
}

/** Everything the walk reaches the phone and the game's icons through. */
export interface Walking {
  device: Device;
  config: Pick<Config, 'package' | 'user' | 'taps' | 'swipes' | 'waits'>;
  data: GameData;

  /** A game icon by its file name, as `pogo_assets` names it. */
  icon: (file: string) => Promise<Image>;

  /** A drag from one point to another over `ms`, as fractions of the screen: the touchscreen's, where there is one. */
  drag: (from: Point, to: Point, ms: number) => Promise<void>;

  /** Hands over every screenshot read, named for the species and form, for `--keep-screens`. */
  keep: (name: string, image: Image) => void;
  say: (message: string) => void;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** How many screenshots of one form's CAUGHT tab a read may take before its foot is given up on. */
const FRAMES = 12;

/**
 * How long a drag down the grid takes, in milliseconds. The grid flings where an entry does not: dragged 0.32 of the
 * height in a second it went on 14 rows past, and 0.15 in a second and a half it moved the one row the finger did.
 */
const GRID_DRAG_MS = 2000;

/**
 * How much of an entry has to change across a swipe for it to have moved, as `difference` measures it below the model.
 * An entry left where it was still changes by as much as 0.155, the light bands of its backdrop sweeping across it;
 * scrolled or swiped to another, half of it does.
 */
const MOVED = 0.3;

/**
 * How still an entry has to be to read. Its light bands move a pixel by little, but over so much of it that by
 * `settled`'s own measure an entry is never still, and each of the three screenshots a species took cost all four
 * attempts. By over 32 instead, 16 pairs of a still entry changed no more than 0.08% on a Pixel 4 XL, where one still
 * scrolling 0.8s after a drag changed 1.8%.
 */
const STILL: Stillness = { by: 32, share: 0.005 };

/** One screenshot of the walk's, and its text. */
interface Shot {
  image: Image;
  lines: Line[];
}

const shoot = async (device: Device): Promise<Shot> => {
  const image = await settled(device, STILL);

  return { image, lines: await pokedexLines(image) };
};

/** The tabs along the foot of the region list, in the game's order, and which of an entry's tiles each counts. */
export const TABS: readonly { label: string; counts: (entry: Entry) => boolean }[] = [
  { label: 'POKÉMON', counts: (e) => e.caught },
  ...(['shiny', 'lucky', 'xxl', 'xxs', 'gmax'] as const).map((key) => ({ label: CATEGORIES[key], counts: has(key) })),
  { label: 'MEGA', counts: (e: Entry) => has('mega')(e) || has('megaX')(e) || has('megaY')(e) },
  ...(['shadow', 'purified', 'perfect'] as const).map((key) => ({ label: CATEGORIES[key], counts: has(key) })),
];

/** Whether a read of an entry's genders names one, solid or dashed, which an entry with any genders draws. */
const namesGender = (genders: Genders | null): genders is Genders =>
  genders?.male !== undefined || genders?.female !== undefined;

/** Whether any form of an entry has `key` registered, which is what fills the species' tile in that tab. */
function has(key: Category) {
  return (entry: Entry) => entry.forms.some((form) => form[key] === true);
}

/**
 * The regions in the order the list draws them: by their first species, but for Unidentified, which the game puts
 * last, after Paldea, though Meltan's 808 comes between Alola's and Galar's.
 */
const LISTED = [...GENERATIONS, ...SUB_REGIONS]
  .sort((a, b) => a.first - b.first)
  .map((r) => r.region)
  .concat(UNIDENTIFIED.region);

/** A region where the game's count and the record's disagree, on one tab. */
export interface Mismatch {
  tab: string;
  region: string;
  game: number;
  record: number;
}

/**
 * What every step of the walk reaches the phone and the icons through, and the two things the steps share across a
 * walk: whether the game has been brought to the front yet, and the icons fetched so far, each once however many
 * entries ask for it.
 */
export interface Walker extends Walking {
  fronted: Promise<void> | null;
  icons: Map<string, Promise<Image | null>>;
}

/** A walker over `walking` that has fronted nothing and fetched no icon yet. */
export const walker = (walking: Walking): Walker => ({ ...walking, fronted: null, icons: new Map() });

/** Where a point given as fractions of the screen is on `image`, in pixels. */
const at = (image: Image, [x, y]: Point): Point => [x * image.width, y * image.height];

const tap = async (w: Walker, p: Point, wait = w.config.waits.tap) => {
  await w.device.tap(p);
  await sleep(wait);
};

/** An icon, fetched once however many entries ask for it, and null where it cannot be had. */
function iconOf(w: Walker, file: string): Promise<Image | null> {
  let held = w.icons.get(file);

  if (!held) {
    held = w.icon(file).catch((error: unknown) => {
      w.say(`  ${file} could not be had (${String(error)}), so nothing is matched against it`);

      return null;
    });
    w.icons.set(file, held);
  }

  return held;
}

/** The icons of `files`, each once, leaving out any the game master names no file for or that cannot be had. */
export async function candidates(
  w: Walker,
  files: readonly { name: string | null; file: string | null }[],
): Promise<Candidate[]> {
  const seen = new Set<string>();
  const held: Candidate[] = [];

  for (const { name, file } of files) {
    if (file === null || seen.has(file)) {
      continue;
    }

    seen.add(file);
    const image = await iconOf(w, file);

    if (image) {
      held.push({ name, icon: image });
    }
  }

  return held;
}

/** A species' forms by their icons: every one the game master names that is not a costume. */
export const formsOf = (data: GameData, dex: number): Form[] => data.forms.filter((f) => f.dex === dex && !f.costume);

/**
 * A species' costumes by their icons: every costume the game master lists for it, and every form that is not the plain
 * one, since `Copy 2019` and `Goggles 2026` are forms there and costumes on the entry.
 */
export const costumeFiles = (data: GameData, dex: number) => [
  ...data.costumeIcons.filter((c) => c.dex === dex).map((c) => ({ name: c.name, file: c.icon })),
  ...data.forms.filter((f) => f.dex === dex && f.form !== null).map((f) => ({ name: f.form, file: f.icon })),
];

/**
 * Gets to the list of regions from wherever the game is: the map, the main menu, an entry or its grid. An entry closes
 * to its grid, and the grid's own button opens the list.
 */
async function toList(w: Walker) {
  const { device, config, say } = w;

  await (w.fronted ??= toFront(device, config, say));

  // Two taps from an entry, the furthest in a walk leaves it, and three more from the map: the menu opened and the
  // Pokédex opened from it. Each tap is made only on a screen known to be what it is for: the main menu's Poké Ball is
  // where a walking avatar can carry a stop, and where a dialog keeps its buttons.
  for (let attempt = 0; attempt < 6; attempt++) {
    const image = await settled(device);

    if (countsOn(await listLines(image), image).length > 0) {
      return;
    }

    const lines = await ocr(image);
    const shown = await pokedexLines(image);
    const regions = regionsButtonOf(shown);

    // The grid and an entry are asked before the main menu is, which is known by its `POKÉMON` label: so is the tab of
    // that name in the grid's strip, wherever it is not the tab selected and its label is dark on light.
    if (regions) {
      await tap(w, centre(regions), config.waits.search);
      continue;
    }

    // And before a dialog is, since the Pokédex's backdrop darkens towards its foot as a dialog's scrim does.
    if (isEntry(shown)) {
      await tap(w, at(image, config.taps.closeDetail), config.waits.menu);
      continue;
    }

    if (isMainMenu(lines)) {
      await tap(w, at(image, config.taps.pokedexButton), config.waits.search);
      continue;
    }

    // Before the main menu's tap, which a pop-up over the map takes and does nothing with (#1046).
    const later = laterOf(shown);

    if (later) {
      say('  a pop-up was over the map; putting it off with its LATER');
      await tap(w, centre(later), config.waits.menu);
      continue;
    }

    if (dialogOpen(lines, image)) {
      say('  a dialog was open; closing it with Back');
      await device.key(KEY.BACK);
      await sleep(config.waits.tap);
      continue;
    }

    await tap(w, at(image, config.taps.mainMenu), config.waits.menu);
    const after = await device.screenshot();

    if (isMainMenu(await ocr(after))) {
      continue;
    }

    // Tried again only where the button is drawn as it was, which is what a tap the phone dropped leaves (#1058).
    // Thrown otherwise: a tap that opened something else — the stop a walking avatar carried under the Poké Ball —
    // leaves a screen nothing here knows the controls of, and every further tap there is a guess.
    if (!buttonKept(image, after, config.taps.mainMenu)) {
      throw new Error('the main menu did not open; open the Pokédex by hand and run again');
    }

    say('  the main menu did not open, the map left as it was; tapping it again');
  }

  throw new Error('could not find the Pokédex; open its list of regions by hand and run again');
}

/** The tab a label in the strip names, by its place in `TABS`, or -1 for one that names none. */
export const tabOf = (text: string) =>
  TABS.findIndex(({ label }) => fold(text) === fold(label) || (label === CATEGORIES.perfect && readsPerfect(text)));

/** The labels of the tab strip along the foot of a screen `height` high, left to right. */
export const stripOf = (lines: readonly Line[], height: number) =>
  lines
    .filter((l) => l.top > height * 0.8 && l.top < height * 0.9 && tabOf(l.text) >= 0)
    .sort((a, b) => a.left - b.left);

/**
 * Which label of `strip` to tap for the tab `label`: its own where it is in sight, and otherwise the furthest one in
 * sight towards it, since the strip scrolls the tab tapped to its middle and so brings more of the strip in from that
 * side. Undefined where the strip shows no tab at all.
 */
export function tabTap(strip: readonly Line[], label: string): { line: Line; arrived: boolean } | undefined {
  const wanted = tabOf(label);
  const found = strip.find((l) => tabOf(l.text) === wanted);

  if (found) {
    return { line: found, arrived: true };
  }

  const towards = strip.every((l) => tabOf(l.text) > wanted) ? strip[0] : strip.at(-1);

  return towards && { line: towards, arrived: false };
}

/**
 * Selects a tab of the region list, stepping the strip along to it where it is out of sight. The Pokédex opens on
 * whichever tab was last left selected, so the one wanted can be either way along.
 */
async function toTab(w: Walker, label: string) {
  for (let attempt = 0; attempt < TABS.length; attempt++) {
    const image = await settled(w.device);
    const chosen = tabTap(stripOf(await pokedexLines(image), image.height), label);

    if (!chosen) {
      break;
    }

    await tap(w, centre(chosen.line), w.config.waits.search);

    if (chosen.arrived) {
      return;
    }
  }

  throw new Error(`could not find the ${label} tab of the Pokédex`);
}

/**
 * Whether the list of regions is to be dragged up to reach `region`'s card, by the regions whose cards are in sight:
 * up where every one of them comes after it, and down otherwise, the list being wherever the last walk or tally left
 * it.
 */
export const listUp = (shown: readonly string[], region: string) =>
  shown.length > 0 && shown.every((r) => LISTED.indexOf(r) > LISTED.indexOf(region));

/** A tile of a region's grid, by the number under it. */
export interface GridTile {
  line: Line;
  number: number;
}

/**
 * The grid's tiles by the number under each, which the plain read gets exactly, clear of the counts pinned over the top
 * and of the tabs along the foot of a screen `height` high, a tap on either doing something else.
 */
export const gridTilesOf = (lines: readonly Line[], height: number): GridTile[] =>
  lines
    .filter((line) => line.top > height * 0.15 && line.top < height * 0.78 && /^\d{4}$/.test(line.text.trim()))
    .map((line) => ({ line, number: Number(line.text) }));

/**
 * The order to try the tiles in to open the entry for `from`: `from`'s own, those after it, then those before it
 * nearest first, since a tile of a species not seen opens nothing. Every tile in sight rather than the first few, since
 * every one from `from` on can be a species not yet seen.
 */
export const tileOrder = (tiles: readonly GridTile[], from: number): GridTile[] => [
  ...tiles.filter((t) => t.number >= from).sort((a, b) => a.number - b.number),
  ...tiles.filter((t) => t.number < from).sort((a, b) => b.number - a.number),
];

/**
 * Opens the entry for `from`, or the first seen after it: the card of its region in the list, then the first tile of
 * that region's grid to open an entry, then a swipe at a time to `from`. A tile of a species not yet seen opens
 * nothing, so the tiles are tried along the first rows until one does.
 */
async function open(w: Walker, from: number): Promise<Shot> {
  const { device, config, data, drag, say } = w;
  const region = regionIn(from);

  if (region === null) {
    throw new Error(`#${from} is past the last species, so there is no region to open it in`);
  }

  let tapped = false;

  for (let attempt = 0; attempt < 6 && !tapped; attempt++) {
    const image = await settled(device);
    const lines = await listLines(image);
    const card = lines.find((l) => fold(l.text) === fold(region));

    if (card) {
      await tap(w, centre(card), config.waits.search);
      tapped = true;
      continue;
    }

    // Towards it along the list. Dragged in the middle, where a drag the phone took as a tap would open a region rather
    // than press anything else.
    const up = listUp(
      countsOn(lines, image).map((c) => c.region),
      region,
    );
    await drag(up ? [0.5, 0.38] : [0.5, 0.7], up ? [0.5, 0.7] : [0.5, 0.38], SCROLL_DRAG_MS);
    await sleep(config.waits.scroll);
  }

  if (!tapped) {
    throw new Error(
      `could not find ${region}'s card in the Pokédex's list of regions; open its grid by hand and run again`,
    );
  }

  // Dragged on down the region until `from` or one after it is in sight, a drag bringing in two rows where a swipe
  // brings in one species.
  let tiles: GridTile[] = [];

  for (let drags = 0; drags < 40; drags++) {
    const grid = await settled(device);

    tiles = gridTilesOf(await ocr(grid), grid.height);

    if (tiles.length === 0 || tiles.some((t) => t.number >= from)) {
      break;
    }

    // Slowly enough that the grid stops where the finger does: at a second for the drag, it flings on fourteen rows.
    await drag([SCROLL_STRIP, 0.7], [SCROLL_STRIP, 0.4], GRID_DRAG_MS);
    await sleep(config.waits.scroll);
  }

  for (const { line } of tileOrder(tiles, from)) {
    await tap(w, centre(line), config.waits.search);
    let shot = await shoot(device);
    let dex = dexOn(shot.lines, data);

    // An entry that opened with its title unread is read again, as a step reads one, and closed where it still will
    // not, so the next tile is tapped on the grid rather than over the entry.
    for (let again = 0; dex === null && isEntry(shot.lines) && again < 2; again++) {
      shot = await shoot(device);
      dex = dexOn(shot.lines, data);
    }

    if (dex === null) {
      if (isEntry(shot.lines)) {
        await tap(w, at(shot.image, config.taps.closeDetail), config.waits.menu);
      }

      continue;
    }

    // Along to `from` either way, the tile tapped being any of the region's first few: back while the one before is
    // still `from` or past it, and on again from the one that was not, then on while short of it.
    let back = await previous(w, dex);

    while (back && back[1] >= from) {
      [shot, dex] = back;
      back = await previous(w, dex);
    }

    // Where the step on again fails, the phone is left on the one before `from`, and that is where the walk goes on
    // from: never a screenshot of an entry the phone is no longer showing.
    const forward = back ? ((await next(w, back[1])) ?? back) : null;

    if (forward) {
      [shot, dex] = forward;
    }

    while (dex < from) {
      const moved = await next(w, dex);

      if (!moved) {
        break;
      }

      [shot, dex] = moved;
    }

    say(`Walking the Pokédex from #${dex}`);

    return shot;
  }

  throw new Error(`no tile in sight in ${region} opened an entry; open one by hand and run again`);
}

/**
 * Swipes from the entry for `dex` to the next or, `back`, to the one before, answering where it landed and its number,
 * or null where the swipe went nowhere twice: the end of the Pokédex that way, a swipe the phone dropped leaving the
 * same screen, so it is made twice before it is believed.
 *
 * Only a screen that did not move is swiped again. One that moved and whose title did not read is the next entry read
 * badly, and a second swipe would go past it to the one after, never reading it: so it is read again, and refused where
 * it still will not, rather than skipped.
 */
async function step(w: Walker, dex: number, back: boolean): Promise<[Shot, number] | null> {
  const { device, config, data, drag } = w;
  const [grab, drop] = config.swipes.next;

  // One screenshot rather than a settled one: every step starts from an entry the walk last read once it stood still.
  let before = await device.screenshot();

  for (let attempt = 0; attempt < 2; attempt++) {
    await (back ? drag(drop, grab, 300) : drag(grab, drop, 300));
    await sleep(config.waits.swipe);
    let after = await shoot(device);
    let now = dexOn(after.lines, data);
    const moved = difference(before, after.image, 0.34, 0.95) > MOVED;

    for (let again = 0; now === null && moved && again < 2; again++) {
      after = await shoot(device);
      now = dexOn(after.lines, data);
    }

    if (now !== null && now !== dex) {
      return [after, now];
    }

    if (now === null && moved) {
      throw new Error(`the entry ${back ? 'before' : 'after'} #${dex} would not read; walk on from it with --from`);
    }

    before = after.image;
  }

  return null;
}

const next = (w: Walker, dex: number) => step(w, dex, false);
const previous = (w: Walker, dex: number) => step(w, dex, true);

/**
 * Back to the top of the entry for `dex`: to the next entry and back, or to the one before and back at the end. Checked
 * by its number rather than trusted, since a swipe either way that lands one entry off would leave the walk reading the
 * next species as a form of this one and then skipping it; one that lands off is stepped back towards `dex`, and one
 * that cannot be is refused.
 */
async function reopen(w: Walker, dex: number): Promise<Shot> {
  const moved = await next(w, dex);
  let landed = moved ? await previous(w, moved[1]) : await previous(w, dex).then((back) => back && next(w, back[1]));

  for (let tries = 0; landed && landed[1] !== dex && tries < 2; tries++) {
    landed = landed[1] < dex ? await next(w, landed[1]) : await previous(w, landed[1]);
  }

  if (!landed || landed[1] !== dex) {
    throw new Error(`could not get back to the top of #${dex}'s entry`);
  }

  return landed[0];
}

/**
 * A tile of the form row, where a tap reaches it on the entry as it opens, and where it was seen: the screenshot and
 * the box it is in there, which differ for one only a drag brought up.
 */
type Placed = FormTile & { label: string | null; image: Image; at: Box };

/** What one form's CAUGHT tab holds, read down to its foot; `unplaced` is `CostumeReader`'s. */
export interface View {
  tiles: Map<Category | null, { look: Look; registered: boolean; box: Box; image: Image }>;
  costumes: Costume[];
  unplaced: boolean;
  genders: Genders | null;
}

/**
 * Whether a tap on `box` selects it, by the white frame the game moves to what it selects: never a form not
 * registered, and taken to be never a category not registered either. Tapped twice before that is concluded, since the
 * phone drops a tap now and then, and a registered one would go down as not. Answers the screenshot that shows it
 * selected, or null.
 */
async function selects(w: Walker, box: Box): Promise<Image | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    await tap(w, [box.left + box.width / 2, box.top + box.height / 2]);
    const image = await settled(w.device, STILL);

    if (framed(image, box)) {
      return image;
    }
  }

  return null;
}

/**
 * Whether a SHINY tile drawn as a silhouette is registered after all, which for some species it is: Ekans's is drawn
 * like the 100% and XXL silhouettes beside it, yet a tap selects it and turns the model shiny. One that selects is put
 * back to the form's own tile, since over the shiny's gold backdrop a tile's red stands no more than 6 above it on
 * `ekans-shiny-0.png`, where `rowsBetween` and `formsOn` tell a tile by more than 10.
 */
async function shinyAfterAll(w: Walker, image: Image, box: Box, name: string) {
  if (!(await selects(w, box))) {
    return false;
  }

  if (!(await selects(w, ownBeside(image, box)))) {
    w.say(`  ${name}: the form's own tile would not select again after SHINY did, so what is below may misread`);
  }

  return true;
}

/** Reads the CAUGHT tab of the form showing, from `first` down a drag at a time until `SEE ALL` is on the screen. */
async function view(w: Walker, first: Shot, dex: number, name: string): Promise<View> {
  const { device, config, data, drag, keep } = w;
  const tiles: View['tiles'] = new Map();
  const costumes = new CostumeReader(await candidates(w, costumeFiles(data, dex)));
  let genders: Genders | null = null;
  let shot = first;
  let below = false;

  for (let frame = 0; frame < FRAMES; frame++) {
    keep(`${name}-${frame}`, shot.image);
    const { image, lines } = shot;
    const found = gendersOn(image, lines);

    // A read that names no gender is a genderless species' or a misread, which `gendersOf` tells apart, so the next
    // frame's gets its turn.
    genders ??= namesGender(found) ? found : null;

    const caught = caughtOn(image, lines, below);

    below ||= headerOf(lines) !== undefined;

    for (const { category, look, box } of caught) {
      if (!tiles.has(category)) {
        const registered = look === 'icon' || (category === 'shiny' && (await shinyAfterAll(w, image, box, name)));

        tiles.set(category, { look, registered, box, image });
      }
    }

    costumes.read(image, lines, caught);

    if (seeAllOf(lines)) {
      break;
    }

    await drag([SCROLL_STRIP, 0.7], [SCROLL_STRIP, 0.38], SCROLL_DRAG_MS);
    await sleep(config.waits.scroll);
    shot = await shoot(device);
  }

  return { tiles, costumes: costumes.costumes, unplaced: costumes.unplaced, genders };
}

/** What a form's view says of it, by the record's keys, in the order the game draws its tiles. */
export function formEntryOf(form: Named, { tiles }: View): FormEntry {
  const entry: FormEntry = { form, caught: tiles.get(null)?.registered === true };

  for (const category of Object.keys(CATEGORIES) as Category[]) {
    const tile = tiles.get(category);

    if (tile) {
      entry[category] = tile.registered;
    }
  }

  return entry;
}

/** The form a view is of, by its own tile's icon among the species' forms, or undefined where that does not settle. */
async function identityOf(w: Walker, { tiles }: View, dex: number) {
  const own = tiles.get(null);
  const forms = await candidates(
    w,
    formsOf(w.data, dex).map((f) => ({ name: f.form, file: f.icon })),
  );

  return own ? iconIn(own.image, own.box, caughtFrame(own.image, own.box), own.look, forms) : undefined;
}

/** Reads the entry showing in `top`, every form of it, and answers it; `top` is its screenshot at its top. */
async function read(w: Walker, top: Shot, dex: number): Promise<Entry> {
  const { device, config, data, drag } = w;
  const forms = formsOf(data, dex);
  const species = forms[0]?.species ?? data.forms.find((f) => f.dex === dex)?.species ?? String(dex);
  const notes: string[] = [];
  const tag = String(dex).padStart(4, '0');
  const title = titleOf(top.lines);
  const band = formBand(top.image, top.lines);
  const opened = formsOn(top.image, band.from, band.to);

  // One form: its CAUGHT tab, from where the entry opened.
  if (opened.length < 2) {
    const seen = await view(w, top, dex, tag);
    const named = await identityOf(w, seen, dex);

    return entryOf({
      dex,
      species,
      notes,
      views: [{ form: named === undefined ? null : named, seen }],
      genders: await gendersOf(w, top, dex, species, notes, [seen.genders]),
    });
  }

  const openedLabels = await labelsOf(top.image, opened);
  const tiles: Placed[] = opened.map((tile, i) => ({
    ...tile,
    label: openedLabels[i] ?? null,
    image: top.image,
    at: tile.box,
  }));
  let shot = top;

  // Where the row of icons is not on the screen the forms run on below its foot, as Unown's 28 do: a drag brings the
  // rest up, and each is placed where it would be on the entry opened by how far the title moved.
  if (!band.ended && title) {
    await drag([SCROLL_STRIP, 0.6], [SCROLL_STRIP, 0.4], SCROLL_DRAG_MS);
    await sleep(config.waits.scroll);
    const lower = await shoot(device);
    const moved = titleOf(lower.lines);

    if (moved) {
      const shift = title.top - moved.top;
      const foot = Math.max(...opened.map((t) => t.box.top + t.box.height)) - shift;
      const more = formsOn(lower.image, foot + 4, formBand(lower.image, lower.lines).to);
      const labels = await labelsOf(lower.image, more);

      tiles.push(
        ...more.map((tile, i) => ({
          ...tile,
          box: { ...tile.box, top: tile.box.top + shift },
          label: labels[i] ?? null,
          image: lower.image,
          at: tile.box,
        })),
      );
    }

    shot = await reopen(w, dex);
  }

  const views: { index: number; form: Named; seen: View }[] = [];
  const silhouettes: { index: number; tile: Placed }[] = [];
  let scrolled = false;

  for (const [index, tile] of tiles.entries()) {
    const { label } = tile;

    if (tile.look === 'silhouette') {
      silhouettes.push({ index, tile });
      continue;
    }

    // Back to the top for every form after the first read, which left the entry scrolled to its foot; the form showing
    // then is the one the entry opens on, so that one is read without a tap.
    if (scrolled) {
      shot = await reopen(w, dex);
    }

    if (!tile.selected) {
      // A tile under the close button or off the foot is brought up by a drag first, and found again by how far the
      // title moved, which is how far everything under it did.
      let y = tile.box.top + tile.box.height / 2;

      if (y > shot.image.height * 0.85) {
        const titleBefore = title?.top ?? 0;
        await drag([SCROLL_STRIP, 0.6], [SCROLL_STRIP, 0.4], SCROLL_DRAG_MS);
        await sleep(config.waits.scroll);
        scrolled = true;
        shot = await shoot(device);
        const titleAfter = titleOf(shot.lines)?.top;
        y -= titleBefore - (titleAfter ?? titleBefore);
      }

      // A form the game will not select is one not registered, whatever its tile looked like: the tap leaves the form
      // that was showing selected, and its tab would be read as this one's.
      const selected = await selects(w, { ...tile.box, top: y - tile.box.height / 2 });

      if (!selected) {
        silhouettes.push({ index, tile });
        continue;
      }

      shot = { image: selected, lines: await pokedexLines(selected) };
    }

    scrolled = true;
    const seen = await view(w, shot, dex, `${tag}-${index + 1}`);
    const byPlace = placedForm(top.lines, tile.box, forms);
    const byLabel = label === null ? null : formLabelled(label, forms);
    const byIcon = await identityOf(w, seen, dex);
    const named = byPlace ?? byLabel;

    if (byLabel && byIcon !== undefined && byLabel.form !== byIcon) {
      notes.push(`form ${index + 1} is labelled ${label}, where its icon is ${byIcon ?? 'the plain form'}`);
    }

    views.push({
      index,
      form: named ? named.form : byIcon === undefined ? { unidentified: index + 1 } : byIcon,
      seen,
    });
  }

  // A silhouette under the battle-only heading is named by its place, as a registered tile there is.
  const apart = silhouettes.flatMap(({ index, tile }) => {
    const form = placedForm(top.lines, tile.box, forms);

    return form ? [{ index, form: form.form }] : [];
  });
  const unregistered = silhouettesNamed(
    silhouettes
      .filter(({ index }) => !apart.some((a) => a.index === index))
      .map(({ index, tile }) => ({ index, image: tile.image, box: tile.at, label: tile.label })),
    forms,
    await candidates(
      w,
      forms.map((f) => ({ name: f.form, file: f.icon })),
    ),
    [...views, ...apart].flatMap((v) => (typeof v.form === 'object' && v.form !== null ? [] : [v.form])),
  );

  notes.push(...unregistered.notes);
  views.push(
    ...[...apart, ...unregistered.forms].map(({ index, form }) => ({
      index,
      form,
      seen: { tiles: new Map(), costumes: [], unplaced: false, genders: null },
    })),
  );

  // In the order the game draws the forms, rather than the order they were read in.
  views.sort((a, b) => a.index - b.index);

  // A form not registered is not viewed, so a species with none registered has only the entry as it opened to say its
  // genders, as Golem's on `golem-0.png` does (#1070).
  const genders = await gendersOf(w, top, dex, species, notes, [
    ...views.map(({ seen }) => seen.genders),
    gendersOn(top.image, top.lines),
  ]);

  return entryOf({ dex, species, notes, views, genders });
}

/**
 * The genders of the species `dex`, by the first of `reads` that names one. Where none does, none for a species the
 * game master gives no gender, whose entry draws an empty ring; any other draws ♂ or ♀ at least, so its reads were
 * misreads, and its entry's top is read once more, after leaving it for the next and coming back. Where that names none
 * either, the line says so.
 *
 * A full walk read no genders for Omanyte or Chikorita, each gendered and caught and each straight after a genderless
 * species. Why is not known: since then they have read both every time, opened from the grid once each and swiped to
 * from the species before nine times between them (#1071).
 */
async function gendersOf(
  w: Walker,
  top: Shot,
  dex: number,
  species: string,
  notes: string[],
  reads: readonly (Genders | null)[],
): Promise<Genders> {
  const first = reads.find(namesGender);

  if (first) {
    return first;
  }

  if (formsOf(w.data, dex).every((f) => f.genderless)) {
    return {};
  }

  const again = await reopen(w, dex);
  w.keep(`${String(dex).padStart(4, '0')}-genders`, again.image);
  const genders = gendersOn(again.image, again.lines);

  if (namesGender(genders)) {
    return genders;
  }

  notes.push(`no genders read for ${species}, which has them`);

  return {};
}

/** The line for a species, out of what each of its forms' views read and the `genders` they come to. */
export function entryOf({
  dex,
  species,
  notes,
  views,
  genders,
}: {
  dex: number;
  species: string;
  notes: string[];
  views: readonly { form: Named; seen: View }[];
  genders: Genders;
}): Entry {
  const forms = views.map(({ form, seen }) => formEntryOf(form, seen));
  const held: Costume[] = [];

  // One costume where two forms' tabs draw one in the same place and no name says they differ, a name settling it
  // where only one of them did. Whether the game draws a species' costumes under each of its forms alike is unchecked:
  // where it draws each form's own, two forms with a costume each that no icon names go down as one.
  for (const { seen } of views) {
    for (const costume of seen.costumes) {
      const same = held.find(
        (h) =>
          h.slot === costume.slot && (h.name === undefined || costume.name === undefined || h.name === costume.name),
      );

      if (!same) {
        held.push({ ...costume });
      } else if (same.name === undefined) {
        same.name = costume.name;
      }
    }
  }

  const costumes = held.map(({ name }, i): Named => {
    if (name !== undefined) {
      return name;
    }

    notes.push(`costume ${i + 1} is none of ${species}'s icons closely enough to name`);

    return { unidentified: i + 1 };
  });

  if (views.some(({ seen }) => seen.unplaced)) {
    notes.push(`some of ${species}'s costumes could not be lined up with those above them, so are not counted`);
  }

  return { dex, species, caught: forms.some((f) => f.caught), genders, forms, costumes, notes };
}

/**
 * Every entry from `from` to `to`, read in turn, from wherever the game is: the walk ends past `to` or where a swipe
 * goes nowhere, which is the end of the Pokédex.
 */
async function* walk(w: Walker, from: number, to: number): AsyncGenerator<Entry> {
  await toList(w);
  await toTab(w, TABS[0]?.label ?? 'POKÉMON');
  let shot = await open(w, from);
  let dex = dexOn(shot.lines, w.data);

  // Short of `from` where nothing from it on has been seen: `open` swipes on from the last species seen before it and
  // stops there. That species is outside the walk, and a line for it would stand beside the one the record keeps.
  if (dex !== null && dex < from) {
    w.say(`Nothing from #${from} on has been seen, the last species seen before it being #${dex}`);

    return;
  }

  while (dex !== null && dex <= to) {
    const entry = await read(w, shot, dex);
    yield entry;

    // Not a swipe further at `to`: nothing past it is wanted, and a swipe onto an entry that would not read would fail
    // a walk that had already read everything it was for.
    if (dex >= to) {
      return;
    }

    const moved = await next(w, dex);

    if (!moved) {
      return;
    }

    [shot, dex] = moved;
  }
}

/**
 * What one tab's region list, `found` region by region, comes to against what `entries` hold: the regions whose counts
 * disagree, and those the tab should have shown that did not read. That is every region on POKÉMON's, and on the
 * others each the record counts anything of, which the game lists too — G-MAX four of them. One that did not read is
 * said, never taken for agreeing, and a card whose count did not read is not compared.
 */
export function tallyTab(
  entries: readonly Entry[],
  { label, counts }: (typeof TABS)[number],
  found: ReadonlyMap<string, number>,
): { mismatches: Mismatch[]; missing: string[] } {
  const expected =
    label === TABS[0]?.label
      ? LISTED
      : LISTED.filter((region) => entries.some((e) => regionIn(e.dex) === region && counts(e)));
  const mismatches: Mismatch[] = [];

  for (const [region, game] of found) {
    const record = entries.filter((e) => regionIn(e.dex) === region && counts(e)).length;

    if (record !== game) {
      mismatches.push({ tab: label, region, game, record });
    }
  }

  return { mismatches, missing: expected.filter((region) => !found.has(region)) };
}

/**
 * What each tab's region list counts against what `entries` hold, region by region, for every region the game prints
 * a count for. Answers the regions that disagree, and the tabs whose list would not read.
 */
async function tally(w: Walker, entries: readonly Entry[]) {
  const { device, config, drag } = w;
  const mismatches: Mismatch[] = [];
  const unread: { tab: string; regions: string[] }[] = [];

  await toList(w);

  for (const tab of TABS) {
    await toTab(w, tab.label);
    const found = new Map<string, number>();

    let shown = await settled(device);

    const take = async (image: Image) => {
      for (const { region, count } of countsOn(await listLines(image), image)) {
        found.set(region, count);
      }
    };

    // A drag along the list, answering whether it moved: where it did not, that end of the list is in sight. Told by
    // the list itself rather than by what reads on it, since a drag can bring in only regions already read.
    const moved = async (up: boolean) => {
      await drag(up ? [0.5, 0.38] : [0.5, 0.7], up ? [0.5, 0.7] : [0.5, 0.38], SCROLL_DRAG_MS);
      await sleep(config.waits.scroll);
      const after = await settled(device);
      const did = difference(shown, after, 0.1, 0.8) > MOVED;

      shown = after;

      return did;
    };

    // Up to the list's top first, it being wherever the walk left it — scrolled to Kalos after `--from 650` — until its
    // first region is in sight or the list stops; then down, reading each screenshot, until it stops at its foot, which
    // the POKÉMON tab's eleven reach in three.
    await take(shown);

    for (let frame = 0; !found.has(LISTED[0] ?? '') && frame < 4 && (await moved(true)); frame++) {
      await take(shown);
    }

    for (let frame = 0; frame < 6 && (await moved(false)); frame++) {
      await take(shown);
    }

    const told = tallyTab(entries, tab, found);

    mismatches.push(...told.mismatches);

    if (told.missing.length > 0) {
      unread.push({ tab: tab.label, regions: told.missing });
    }
  }

  return { mismatches, unread };
}

/** The Pokédex on the phone, and the walk through it. */
export function pokedex(walking: Walking) {
  const w = walker(walking);

  return {
    walk: (from: number, to: number) => walk(w, from, to),
    tally: (entries: readonly Entry[]) => tally(w, entries),
  };
}

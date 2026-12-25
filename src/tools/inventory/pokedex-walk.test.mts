/**
 * The decisions the Pokédex walk makes between taps, each over what a screen read as or what the walk has read so far,
 * with no phone: which tab of the strip to tap, which way along the list of regions, which tile of a grid to try first,
 * which icons to match a tile against, what an entry's views come to, and what a tab's counts say against the record.
 * The walk as a whole, over captured screens, is the `phone-dex-*.test.mts`.
 */

import { expect, test, vi } from 'vitest';
import { type Line } from '../../core/ocr.mts';
import { type GameData } from '../../core/game-master.mts';
import { type Image } from '../../core/png.mts';
import { type Box, type Category, type Costume } from './pokedex.mts';
import {
  candidates,
  costumeFiles,
  entryOf,
  formEntryOf,
  formsOf,
  gridTilesOf,
  listUp,
  stripOf,
  TABS,
  tabOf,
  tabTap,
  tallyTab,
  tileOrder,
  walker,
  type Entry,
  type View,
  type Walking,
} from './pokedex-walk.mts';

/** A line of `text` at `left` and `top`, 100 by 40. */
const line = (text: string, left = 0, top = 0): Line => ({ text, left, top, width: 100, height: 40 });

const IMAGE: Image = { width: 1, height: 1, data: new Uint8Array(4) };
const BOX: Box = { left: 0, top: 0, width: 10, height: 10 };

test('a tab is known by its label however it is cased or accented, and 100% by its number alone', () => {
  expect(tabOf('POKÉMON')).toBe(0);
  expect(tabOf('Pokemon')).toBe(0);
  expect(tabOf('SHINY')).toBe(1);
  expect(tabOf('MEGA')).toBe(TABS.findIndex((t) => t.label === 'MEGA'));
  expect(tabOf('1OO%')).toBe(-1);
  expect(tabOf('100 %')).toBe(TABS.findIndex((t) => t.label === '100%'));
  expect(tabOf('1000')).toBe(-1);
  expect(tabOf('CAUGHT')).toBe(-1);
});

/** By how far above the foot of a screen 1000 wide each is, which is what stays the same on a taller one. */
test('the strip is the tab labels along the foot, left to right, and nothing above or below it', () => {
  for (const height of [1778, 2111, 2222]) {
    const lines = [
      line('LUCKY', 500, height - 320),
      line('100%', 200, height - 365),
      line('SHINY', 200, height - 1000),
      line('Kanto', 100, height - 320),
      line('XXL', 800, height - 100),
    ];

    expect(stripOf(lines, { width: 1000, height }).map((l) => l.text)).toEqual(['100%', 'LUCKY']);
  }
});

test('the tab wanted is tapped where it is in sight, and otherwise the furthest one in sight towards it', () => {
  const strip = [line('LUCKY', 100), line('XXL', 300), line('XXS', 500)];

  expect(tabTap(strip, 'XXL')).toEqual({ line: strip[1], arrived: true });

  // Every tab in sight comes after POKÉMON, so the leftmost is tapped to bring in more from the left.
  expect(tabTap(strip, 'POKÉMON')).toEqual({ line: strip[0], arrived: false });

  // And SHADOW comes after them all, so the rightmost.
  expect(tabTap(strip, 'SHADOW')).toEqual({ line: strip[2], arrived: false });

  expect(tabTap([], 'SHADOW')).toBeUndefined();
});

test('the list of regions is dragged up only where every region in sight comes after the one wanted', () => {
  expect(listUp(['Kalos', 'Alola'], 'Johto')).toBe(true);
  expect(listUp(['Johto', 'Hoenn'], 'Kalos')).toBe(false);
  expect(listUp(['Hoenn', 'Kalos'], 'Sinnoh')).toBe(false);

  // Unidentified comes last on the list, after Paldea, though its species come before Galar's.
  expect(listUp(['Unidentified'], 'Paldea')).toBe(true);
  expect(listUp(['Paldea'], 'Unidentified')).toBe(false);

  // With nothing in sight to go by, down.
  expect(listUp([], 'Kanto')).toBe(false);
});

test("a grid's tiles are its four-digit numbers clear of the counts and the tabs, tried from the one wanted on", () => {
  const tiles = gridTilesOf(
    [
      line('0010', 0, 100),
      line('0004', 0, 300),
      line('0007', 100, 300),
      line('0002', 200, 300),
      line('0009', 0, 500),
      line('12', 0, 500),
      line('0013', 0, 800),
    ],
    1000,
  );

  expect(tiles.map((t) => t.number)).toEqual([4, 7, 2, 9]);

  // `from`'s own and those after it in order, then those before it nearest first.
  expect(tileOrder(tiles, 7).map((t) => t.number)).toEqual([7, 9, 4, 2]);
  expect(tileOrder(tiles, 5).map((t) => t.number)).toEqual([7, 9, 4, 2]);
  expect(tileOrder(tiles, 10).map((t) => t.number)).toEqual([9, 7, 4, 2]);
});

/** A walker that fetches icons with `icon` and reaches no phone, and the lines it said. */
function walking(icon: Walking['icon']) {
  const said: string[] = [];
  const w = walker({
    device: {} as Walking['device'],
    config: {} as Walking['config'],
    data: {} as GameData,
    icon,
    drag: async () => {},
    keep: () => {},
    say: (message) => said.push(message),
  });

  return { w, said };
}

test('an icon is matched against once, fetched once across entries, and left out where it cannot be had', async () => {
  const icon = vi.fn(async (file: string) => {
    if (file === 'gone.png') {
      throw new Error('404');
    }

    return IMAGE;
  });
  const { w, said } = walking(icon);

  const first = await candidates(w, [
    { name: null, file: 'a.png' },
    { name: 'Copy', file: 'a.png' },
    { name: 'Unnamed', file: null },
    { name: 'Gone', file: 'gone.png' },
    { name: 'B', file: 'b.png' },
  ]);

  expect(first.map((c) => c.name)).toEqual([null, 'B']);

  const again = await candidates(w, [
    { name: 'Gone', file: 'gone.png' },
    { name: 'A', file: 'a.png' },
  ]);

  expect(again.map((c) => c.name)).toEqual(['A']);
  expect(icon.mock.calls.map(([file]) => file)).toEqual(['a.png', 'gone.png', 'b.png']);
  expect(said).toEqual(['  gone.png could not be had (Error: 404), so nothing is matched against it']);
});

test("a species' forms are its forms that are not costumes, and its costumes its costume icons and named forms", () => {
  const form = (dex: number, name: string | null, icon: string | null, costume = false) => ({
    dex,
    form: name,
    icon,
    costume,
  });
  const data = {
    forms: [
      form(25, null, 'pm25.icon.png'),
      form(25, 'Copy 2019', 'pm25.fCOPY_2019.icon.png', true),
      form(25, 'Flying', null),
      form(26, null, 'pm26.icon.png'),
    ],
    costumeIcons: [
      { dex: 25, name: 'Holiday 2016', icon: 'pm25.cXMAS_2016.icon.png' },
      { dex: 26, name: 'Holiday 2016', icon: 'pm26.cXMAS_2016.icon.png' },
    ],
  } as unknown as GameData;

  expect(formsOf(data, 25).map((f) => f.form)).toEqual([null, 'Flying']);
  expect(costumeFiles(data, 25)).toEqual([
    { name: 'Holiday 2016', file: 'pm25.cXMAS_2016.icon.png' },
    { name: 'Copy 2019', file: 'pm25.fCOPY_2019.icon.png' },
    { name: 'Flying', file: null },
  ]);
});

/** A view whose tiles are `registered` by category, `null` the form's own, and holding `costumes`. */
function viewOf(
  registered: Partial<Record<Category | 'own', boolean>>,
  costumes: Costume[] = [],
  unplaced = false,
): View {
  const tiles: View['tiles'] = new Map(
    Object.entries(registered).map(([category, is]) => [
      category === 'own' ? null : (category as Category),
      { look: is ? 'icon' : 'silhouette', registered: is, box: BOX, image: IMAGE },
    ]),
  );

  return { tiles, costumes, unplaced, genders: null };
}

test("a form's line has a key for each tile its tab draws, in the game's order, and is caught by its own tile", () => {
  const entry = formEntryOf('Alola', viewOf({ purified: false, own: true, shiny: true, xxl: false }));

  expect(entry).toEqual({ form: 'Alola', caught: true, shiny: true, xxl: false, purified: false });
  expect(Object.keys(entry)).toEqual(['form', 'caught', 'shiny', 'xxl', 'purified']);
  expect(formEntryOf(null, viewOf({})).caught).toBe(false);
});

test('a costume two forms both draw in one place is one, its name taken from whichever named it', () => {
  const notes: string[] = [];
  const entry = entryOf({
    dex: 25,
    species: 'Pikachu',
    notes,
    genders: { male: true },
    views: [
      {
        form: null,
        seen: viewOf({ own: false }, [
          { slot: 0, name: undefined },
          { slot: 1, name: 'Holiday 2016' },
        ]),
      },
      {
        form: 'Flying',
        seen: viewOf({ own: true }, [
          { slot: 0, name: 'Copy 2019' },
          { slot: 1, name: 'Party Hat' },
          { slot: 2, name: undefined },
        ]),
      },
    ],
  });

  expect(entry).toEqual({
    dex: 25,
    species: 'Pikachu',
    caught: true,
    genders: { male: true },
    forms: [
      { form: null, caught: false },
      { form: 'Flying', caught: true },
    ],
    costumes: ['Copy 2019', 'Holiday 2016', 'Party Hat', { unidentified: 4 }],
    notes: ["costume 4 is none of Pikachu's icons closely enough to name"],
  });
  expect(entry.notes).toBe(notes);
});

test('costumes that could not be lined up are said, and a species with no form caught is not caught', () => {
  const entry = entryOf({
    dex: 1,
    species: 'Bulbasaur',
    notes: [],
    genders: {},
    views: [{ form: null, seen: viewOf({ own: false }, [], true) }],
  });

  expect(entry.caught).toBe(false);
  expect(entry.notes).toEqual([
    "some of Bulbasaur's costumes could not be lined up with those above them, so are not counted",
  ]);
});

/** The line for species `dex`, caught or not and shiny or not. */
const species = (dex: number, caught: boolean, shiny = false): Entry => ({
  dex,
  species: String(dex),
  caught,
  genders: {},
  forms: [{ form: null, caught, ...(shiny ? { shiny: true } : {}) }],
  costumes: [],
  notes: [],
});

test("a tab's counts are held to the record region by region, and a region it should list that did not read is said", () => {
  const entries = [species(1, true, true), species(2, true), species(152, false), species(252, true, true)];
  const [pokemon, shiny] = TABS;

  if (!pokemon || !shiny) {
    throw new Error('no POKÉMON or SHINY tab');
  }

  // POKÉMON's should list every region, whatever the record holds of it.
  const all = tallyTab(
    entries,
    pokemon,
    new Map([
      ['Kanto', 2],
      ['Johto', 1],
      ['Hoenn', 1],
    ]),
  );

  expect(all.mismatches).toEqual([{ tab: 'POKÉMON', region: 'Johto', game: 1, record: 0 }]);
  expect(all.missing).toEqual(['Sinnoh', 'Unova', 'Kalos', 'Alola', 'Galar', 'Hisui', 'Paldea', 'Unidentified']);

  // SHINY's only the regions the record has a shiny in, and a region it lists that the record has none of is a
  // mismatch rather than a region missing.
  const shinies = tallyTab(
    entries,
    shiny,
    new Map([
      ['Kanto', 1],
      ['Johto', 1],
    ]),
  );

  expect(shinies.mismatches).toEqual([{ tab: 'SHINY', region: 'Johto', game: 1, record: 0 }]);
  expect(shinies.missing).toEqual(['Hoenn']);
});

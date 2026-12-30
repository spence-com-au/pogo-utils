/**
 * The Pokémon selection screen and the panel a held Pokémon shows, off full-size screenshots of a Pixel 8 Pro's Master
 * League party: an Origin Forme Palkia nicknamed `98%`, a Metagross and a Xerneas. Tesseract has to be installed, as
 * for the inventory readers.
 */

import { afterAll, expect, test } from 'vitest';
import { ocr, type Line } from '../../core/ocr.mts';
import { type Image } from '../../core/png.mts';
import { useWasmEngine } from '../../core/node/test-wasm.mts';
import { type Point } from './layout.mts';
import { isSelection, pinkCell, query, readCard, readPanel, searched, type Hands } from './selection.mts';
import { DATA } from '../../testing/game-master.mts';
import { fixture } from './node/test-fixture.mts';
import { painted } from './node/test-run.mts';

afterAll(useWasmEngine());

test.each([
  ['menu-pixel8-selection', true, false],
  ['menu-pixel8-selection-searched', true, true],
  ['menu-pixel8-search-metagross', true, true],
  ['menu-pixel8-party-master', false, false],
])('%s is the selection screen: %s, searched: %s', async (name, selection, search) => {
  const lines = await ocr(fixture(name));

  expect(isSelection(lines)).toBe(selection);
  expect(searched(lines)).toBe(search);
});

test('searches by dex number and CP, or by either alone', () => {
  expect(query(376, 3986)).toBe('376&cp3986');
  expect(query(undefined, 4673)).toBe('cp4673');
  expect(query(150)).toBe('150');
});

// Palkia tapped, unsearched, at the top of storage in the second row; each searched for, alone in the first cell; and
// Xerneas tapped with a search finding the whole party and a Yveltal of Xerneas's CP: pink past green and white.
test.each([
  ['menu-pixel8-selection', [0.5, 0.559]],
  ['menu-pixel8-search-palkia', [0.185, 0.397]],
  ['menu-pixel8-search-metagross', [0.185, 0.397]],
  ['menu-pixel8-search-party', [0.815, 0.397]],
] as const)('holds the pink cell of %s at %o', (name, [x, y]) => {
  const [hx, hy] = pinkCell(fixture(name)) ?? [NaN, NaN];

  expect(hx).toBeCloseTo(x, 2);
  expect(hy).toBeCloseTo(y, 2);
});

// With the search left from another card, Metagross's, the card tapped is out of view; and the party screen has no
// grid.
test.each(['menu-pixel8-selection-searched', 'menu-pixel8-party-master'])('%s has no pink cell', (name) => {
  expect(pinkCell(fixture(name))).toBeUndefined();
});

// Palkia's card is nicknamed and its silhouette went unread, so its species is the panel's: of the forms that are Water
// and Dragon, the Origin Forme's alone holds Dragon Breath, Spacial Rend and Aqua Tail. Xerneas's Geomancy is half
// hidden behind PGSharp's toolbar, and read among Xerneas's own moves.
test.each([
  [
    'menu-pixel8-held-palkia',
    null,
    { species: 'Palkia', fast: 'Dragon Breath', charged: ['Spacial Rend', 'Aqua Tail'] },
  ],
  [
    'menu-pixel8-held-palkia-low',
    null,
    { species: 'Palkia', fast: 'Dragon Breath', charged: ['Spacial Rend', 'Aqua Tail'] },
  ],
  [
    'menu-pixel8-held-metagross',
    'Metagross',
    { species: 'Metagross', fast: 'Shadow Claw', charged: ['Meteor Mash', 'Earthquake'] },
  ],
  [
    'menu-pixel8-held-xerneas',
    'Xerneas',
    { species: 'Xerneas', fast: 'Geomancy', charged: ['Moonblast', 'Close Combat'] },
  ],
])('reads the panel %s, the card read as %s', async (name, species, panel) => {
  expect(await readPanel(fixture(name), DATA, species)).toEqual(panel);
});

// A white row 11 px under Metagross's panel, whose white rows end at 690, the first row past the 10 px a gap may span
// at 1008 wide: the panel's rows are closed as one, not dropped for the row's.
test('keeps the panel where a white row lies just past its gap', async () => {
  const held = fixture('menu-pixel8-held-metagross');
  const data = held.data.slice();

  data.fill(255, 701 * held.width * 4, 702 * held.width * 4);

  expect(await readPanel({ ...held, data }, DATA, 'Metagross')).toEqual({
    species: 'Metagross',
    fast: 'Shadow Claw',
    charged: ['Meteor Mash', 'Earthquake'],
  });
});

test('reads no panel where none is held', async () => {
  expect(await readPanel(fixture('menu-pixel8-search-metagross'), DATA, 'Metagross')).toBeUndefined();
});

/** A phone showing `screens` in turn and `held` while held, and keeping what it was asked to tap and search for. */
function phone(screens: readonly Image[], held: Image) {
  const shown = [...screens];
  const taps: Point[] = [];
  const searches: string[] = [];
  const hands: Hands = {
    screenshot: () => {
      const next = shown.shift();

      return next ? Promise.resolve(next) : Promise.reject(new Error('no screen left'));
    },
    tap: (at) => {
      taps.push(at);

      return Promise.resolve();
    },
    hold: () => Promise.resolve(held),
    search: (text) => {
      searches.push(text);

      return Promise.resolve();
    },
  };

  return { hands, taps, searches };
}

const asleep = () => Promise.resolve();

/** OCR with `edit` made to the panel's lines, the panel being cropped wider than it is tall and every screen taller. */
const misreading = (edit: (lines: Line[]) => Line[]) => async (image: Image) => {
  const lines = await ocr(image);

  return image.height > image.width ? lines : edit(lines);
};

// Metagross found by `376&cp3986` and held, its panel read with Steel missed, Meteor Mash as Psychic and Earthquake's
// icon run into its name: of the Pokémon that are Psychic alone, Mew alone holds Shadow Claw and Psychic, and among
// Mew's moves the Earthquake row matches nothing. The search rules Mew out, and among Metagross's own moves the row is
// Earthquake.
test('reads a card its dex number found as that species, among its own moves', async () => {
  const held = fixture('menu-pixel8-held-metagross');
  const screens = ['menu-pixel8-selection', 'menu-pixel8-search-metagross', 'menu-pixel8-party-master'].map(fixture);
  const { hands, searches } = phone(screens, held);
  const read = misreading((lines) =>
    lines.map((line) => ({
      ...line,
      text: line.text.replace('Steel', '').replace('Meteor Mash', 'Psychic').replace('Earthquake', 'oO Earthquak'),
    })),
  );

  expect(await readPanel(held, DATA, null, read)).toEqual({
    species: 'Mew',
    fast: 'Shadow Claw',
    charged: ['Psychic'],
  });

  const { panel } = await readCard(hands, asleep, [0.185, 0.6], { species: 'Metagross', cp: 3986 }, DATA, read);

  expect(searches).toEqual(['376&cp3986']);
  expect(panel).toEqual({ species: 'Metagross', fast: 'Shadow Claw', charged: ['Psychic', 'Earthquake'] });
});

// Metagross's panel with its type row unread: proven by its dex number, its moves are read among its own all the same;
// with no species to go on, nothing names it, and the panel goes unread.
test('reads the moves of a proven panel whose types went unread', async () => {
  const held = fixture('menu-pixel8-held-metagross');
  const read = misreading((lines) => lines.filter((line) => !/Steel|Psychic/.test(line.text)));

  expect(await readPanel(held, DATA, 'Metagross', read)).toEqual({
    species: 'Metagross',
    fast: 'Shadow Claw',
    charged: ['Meteor Mash', 'Earthquake'],
  });
  expect(await readPanel(held, DATA, null, read)).toBeUndefined();
});

/** `image` with the rows of pixels from `from` to `to`, in widths, cut out and everything below drawn up over them. */
function cut(image: Image, from: number, to: number): Image {
  const data = image.data.slice();
  const [start, end] = [from, to].map((widths) => Math.round(widths * image.width) * image.width * 4);

  data.copyWithin(start ?? 0, end ?? 0);

  return { ...image, data };
}

// No capture of a one-move panel free of a trainer's name being on hand, a two-move one a move's row shorter:
// Metagross's without Earthquake's, and Xerneas's without Moonblast's and its caption's, which leaves Close Combat's
// caption making it as tall as a panel of two moves.
test.each([
  ['menu-pixel8-held-metagross', [0.6045, 0.6715], { fast: 'Shadow Claw', charged: ['Meteor Mash'] }],
  ['menu-pixel8-held-xerneas', [0.4035, 0.5375], { fast: 'Geomancy', charged: ['Close Combat'] }],
] as const)('reads the second charged move locked off %s with the rows %o cut out', async (name, [from, to], moves) => {
  const species = name.endsWith('xerneas') ? 'Xerneas' : 'Metagross';

  expect(await readPanel(cut(fixture(name), from, to), DATA, species)).toEqual({ species, ...moves, locked: true });
});

// The other charged move's row on the panel and OCR missing it: Metagross's Earthquake, and either of Xerneas's, whose
// captions are rows without a move.
test.each([
  ['menu-pixel8-held-metagross', 'Metagross', /Earthquake/, 'Shadow Claw', 'Meteor Mash'],
  ['menu-pixel8-held-xerneas', 'Xerneas', /Close Combat/, 'Geomancy', 'Moonblast'],
  ['menu-pixel8-held-xerneas', 'Xerneas', /Moonblast/, 'Geomancy', 'Close Combat'],
])('takes no move of %s for locked where OCR missed its row', async (name, species, missed, fast, charged) => {
  const read = misreading((lines) => lines.filter((line) => !missed.test(line.text)));

  expect(await readPanel(fixture(name), DATA, species, read)).toEqual({ species, fast, charged: [charged] });
});

// Earthquake's row drawn black from its icon to its power, and so under 40% white, as a long energy bar's is on a frame
// off the video: the panel is found as ending above it, at the height of a panel of one move, but its right margin runs
// on past the row.
test('takes no move for locked where the panel found stops short of its foot', async () => {
  const held = fixture('menu-pixel8-held-metagross');
  const data = held.data.slice();

  for (let y = 620; y < 665; y++) {
    data.fill(0, (y * held.width + 80) * 4, (y * held.width + 978) * 4);
  }

  expect(await readPanel({ ...held, data }, DATA, 'Metagross')).toEqual({
    species: 'Metagross',
    fast: 'Shadow Claw',
    charged: ['Meteor Mash'],
  });
});

// A long energy bar beside Earthquake's name leaves its row under 40% white, as the 80 energy of a Mega Mewtwo Y's
// `Future Sight+` and its `130+39` did live, where the panel cut off through that row left its mega move unread.
test('reads the last move beside an energy bar that leaves its row little white', async () => {
  const held = painted(fixture('menu-pixel8-held-metagross'), [251, 137, 137], [0.34, 0.623, 0.88, 0.653]);

  expect(await readPanel(held, DATA, 'Metagross')).toEqual({
    species: 'Metagross',
    fast: 'Shadow Claw',
    charged: ['Meteor Mash', 'Earthquake'],
  });
});

/**
 * Metagross's panel read as the Mega Mewtwo Y's #1037 comes from, no capture of one at the screencap's size being on
 * hand: Psychic alone, its three moves' rows reading `fast`, `first` and `second`, and a fourth row reading `fourth`
 * under the third, where a Mega's panel lists its mega move.
 */
const megaMewtwoY = (fourth: string, [fast, first, second] = ['Psycho Cut', 'Focus Blast', 'Psystrike']) =>
  misreading((lines) => {
    const above = lines.find((line) => line.text.includes('Meteor Mash'));
    const last = lines.find((line) => line.text.includes('Earthquake'));

    if (!above || !last) {
      throw new Error("Metagross's charged moves went unread");
    }

    const moves = lines.map((line) => ({
      ...line,
      text: line.text
        .replace('Steel', '')
        .replace('Shadow Claw', fast)
        .replace('Meteor Mash', first)
        .replace('Earthquake', second),
    }));

    return [...moves, { ...last, top: 2 * last.top - above.top, text: fourth }];
  });

// Read among the mega moves alone, the row losing its plus is Future Sight+ rather than Armored Mewtwo's Future Sight,
// and the Mega holding it is named where the silhouette went unread, or read its base form, whose dex number the Mega
// shares.
test.each([
  ['Future Sight+ 130+26', 'Mega Mewtwo Y'],
  ['Future Sight+ 130+26', 'Mewtwo'],
  ['Future Sight 130 26', 'Mewtwo'],
  ['Future Sight+ 130+26', null],
  ['Future Sight 130 26', null],
])("reads a Mega's mega move off a fourth row reading %s, the card read as %s", async (fourth, species) => {
  expect(await readPanel(fixture('menu-pixel8-held-metagross'), DATA, species, megaMewtwoY(fourth))).toEqual({
    species: 'Mega Mewtwo Y',
    fast: 'Psycho Cut',
    charged: ['Focus Blast', 'Psystrike', 'Future Sight+'],
  });
});

// Rows garbled past matching among every move, and the silhouette unread: Psystrike and Future Sight+ name the Mega,
// and the rows the first pass lost are read again among the Mega's own moves. Focus Blast's lost alone leaves the panel
// short of a charged move all the same, its mega move being neither of the two.
test.each([
  ['oO Psycho Cu', 'oO Focus Blas'],
  ['Psycho Cut', 'oO Focus Blas'],
])("reads a Mega's rows %s and %s again among its own moves once its mega move names it", async (fast, first) => {
  const read = megaMewtwoY('Future Sight+ 130+26', [fast, first, 'Psystrike']);

  expect(await readPanel(fixture('menu-pixel8-held-metagross'), DATA, null, read)).toEqual({
    species: 'Mega Mewtwo Y',
    fast: 'Psycho Cut',
    charged: ['Focus Blast', 'Psystrike', 'Future Sight+'],
  });
});

// The game finds no Mega by the CP it draws it with, so a Mega's card is searched for by its dex number alone, which
// proves its species as the search by dex number and CP does another's: Focus Blast's row is garbled past matching
// among every move, and read among the Mega's own.
test("finds a Mega's card by its dex number alone", async () => {
  const screens = ['menu-pixel8-selection', 'menu-pixel8-search-metagross', 'menu-pixel8-party-master'].map(fixture);
  const { hands, searches } = phone(screens, fixture('menu-pixel8-held-metagross'));
  const read = megaMewtwoY('Future Sight+ 130+26', ['Psycho Cut', 'oO Focus Blas', 'Psystrike']);
  const { panel } = await readCard(hands, asleep, [0.185, 0.6], { species: 'Mega Mewtwo Y', cp: 7267 }, DATA, read);

  expect(searches).toEqual(['150']);
  expect(panel).toEqual({
    species: 'Mega Mewtwo Y',
    fast: 'Psycho Cut',
    charged: ['Focus Blast', 'Psystrike', 'Future Sight+'],
  });
});

// Metagross's silhouette read as a Mega's: the dex number shows no pink cell, and its CP finds it, the panel naming it.
test("finds a card misread as a Mega's by its CP", async () => {
  const screens = [
    'menu-pixel8-selection',
    'menu-pixel8-selection-searched',
    'menu-pixel8-search-metagross',
    'menu-pixel8-party-master',
  ].map(fixture);
  const { hands, searches } = phone(screens, fixture('menu-pixel8-held-metagross'));
  const { panel } = await readCard(hands, asleep, [0.185, 0.6], { species: 'Mega Mewtwo Y', cp: 3986 }, DATA);

  expect(searches).toEqual(['150', 'cp3986']);
  expect(panel).toEqual({ species: 'Metagross', fast: 'Shadow Claw', charged: ['Meteor Mash', 'Earthquake'] });
});

// Metagross's panel lists three moves, as a Mega's of one charged move does: its fast move, that one and its mega move.
test("reads a Mega's second charged move locked beside its mega move", async () => {
  const read = misreading((lines) =>
    lines.map((line) => ({
      ...line,
      text: line.text
        .replace('Steel', '')
        .replace('Shadow Claw', 'Psycho Cut')
        .replace('Meteor Mash', 'Psystrike')
        .replace('Earthquake', 'Future Sight+'),
    })),
  );

  expect(await readPanel(fixture('menu-pixel8-held-metagross'), DATA, 'Mewtwo', read)).toEqual({
    species: 'Mega Mewtwo Y',
    fast: 'Psycho Cut',
    charged: ['Psystrike', 'Future Sight+'],
    locked: true,
  });
});

test('reads no ordinary move off a fourth row as a third charged move', async () => {
  expect(await readPanel(fixture('menu-pixel8-held-metagross'), DATA, null, megaMewtwoY('Shadow Ball 100'))).toEqual({
    species: 'Mewtwo',
    fast: 'Psycho Cut',
    charged: ['Focus Blast', 'Psystrike'],
  });
});

// Palkia's silhouette read as Mamoswine, and the search by Mamoswine's dex number not seen to take: the grid unsearched
// shows Palkia's pink cell at the top of storage all the same, which proves nothing of Mamoswine, so the panel names
// it.
test('reads a pink cell shown with no search in force as found by nothing', async () => {
  const screens = ['menu-pixel8-selection', 'menu-pixel8-selection', 'menu-pixel8-party-master'].map(fixture);
  const { hands, taps, searches } = phone(screens, fixture('menu-pixel8-held-palkia'));
  const { panel } = await readCard(hands, asleep, [0.185, 0.6], { species: 'Mamoswine', cp: 4673 }, DATA);

  expect(searches).toEqual(['473&cp4673']);
  expect(panel).toEqual({ species: 'Palkia', fast: 'Dragon Breath', charged: ['Spacial Rend', 'Aqua Tail'] });
  expect(taps, 'the card, the search field and CANCEL, no ⊗').toHaveLength(3);
});

// Palkia read by its silhouette, its search not seen to take and its pink cell in view at the top of storage, and its
// panel read with Water missed, so naming nobody: nothing ruled Palkia out, so the silhouette's species stands.
test('keeps a silhouette nothing ruled out where the panel names nobody', async () => {
  const screens = ['menu-pixel8-selection', 'menu-pixel8-selection', 'menu-pixel8-party-master'].map(fixture);
  const { hands, searches } = phone(screens, fixture('menu-pixel8-held-palkia'));
  const read = misreading((lines) => lines.map((line) => ({ ...line, text: line.text.replace('Water', '') })));
  const { panel } = await readCard(hands, asleep, [0.185, 0.6], { species: 'Palkia', cp: 4673 }, DATA, read);

  expect(searches).toEqual(['484&cp4673']);
  expect(panel).toEqual({ species: 'Palkia', fast: 'Dragon Breath', charged: ['Spacial Rend', 'Aqua Tail'] });
});

// Palkia read by its silhouette, and the results of the search by its dex number read without CANCEL, so unrecognised,
// before its CP alone finds it, and its panel read with Water missed, naming nobody: a screen not recognised showed
// nothing of Palkia either way, so the silhouette's species stands.
test('rules nothing out by a screen unrecognised after the search', async () => {
  const unrecognised = { ...fixture('menu-pixel8-selection-searched') };
  const screens = [
    fixture('menu-pixel8-selection'),
    unrecognised,
    fixture('menu-pixel8-search-palkia'),
    fixture('menu-pixel8-party-master'),
  ];
  const { hands, searches } = phone(screens, fixture('menu-pixel8-held-palkia'));
  const panel = misreading((lines) => lines.map((line) => ({ ...line, text: line.text.replace('Water', '') })));
  const read = async (image: Image) =>
    image === unrecognised ? (await ocr(image)).filter((line) => !/CANCEL/i.test(line.text)) : panel(image);
  const result = await readCard(hands, asleep, [0.185, 0.6], { species: 'Palkia', cp: 4673 }, DATA, read);

  expect(searches).toEqual(['484&cp4673', 'cp4673']);
  expect(result.panel).toEqual({ species: 'Palkia', fast: 'Dragon Breath', charged: ['Spacial Rend', 'Aqua Tail'] });
});

// The search by Metagross's dex number shows no pink cell, ruling Metagross out, and its CP alone finds the card. A row
// garbled past matching among every move, `oO Meteor Mas`, would be Meteor Mash among Metagross's moves, but is not
// read among them: with Earthquake unread and Shadow Claw alone left, nothing names the card.
test('reads a card the CP alone found among every move, its silhouette ruled out', async () => {
  const screens = [
    'menu-pixel8-selection',
    'menu-pixel8-selection-searched',
    'menu-pixel8-search-metagross',
    'menu-pixel8-party-master',
  ].map(fixture);
  const { hands, searches } = phone(screens, fixture('menu-pixel8-held-metagross'));
  const read = misreading((lines) =>
    lines.flatMap((line) =>
      /Earthquake/.test(line.text) ? [] : [{ ...line, text: line.text.replace('Meteor Mash', 'oO Meteor Mas') }],
    ),
  );
  const { panel } = await readCard(hands, asleep, [0.185, 0.6], { species: 'Metagross', cp: 3986 }, DATA, read);

  expect(searches).toEqual(['376&cp3986', 'cp3986']);
  expect(panel).toEqual({ species: null, fast: 'Shadow Claw', charged: [] });
});

// The search by Metagross's dex number takes and shows no pink cell, and OCR misses the toggle on the next search's
// results: the first is in force all the same, so ⊗ is tapped before CANCEL, five taps with the card's and two
// searches'.
test('clears a search that took before one OCR does not see take', async () => {
  const filtered = fixture('menu-pixel8-selection-searched');
  const unseen = { ...filtered };
  const screens = [fixture('menu-pixel8-selection'), filtered, unseen, fixture('menu-pixel8-party-master')];
  const { hands, taps, searches } = phone(screens, fixture('menu-pixel8-held-metagross'));
  const read = async (image: Image) =>
    (await ocr(image)).filter((line) => image !== unseen || !/evolutionary/i.test(line.text));
  const { why } = await readCard(hands, asleep, [0.185, 0.6], { species: 'Metagross', cp: 3986 }, DATA, read);

  expect(searches).toEqual(['376&cp3986', 'cp3986']);
  expect(why).toBe('the search did not take');
  expect(taps).toHaveLength(5);
});

/**
 * The names, CPs and move labels read off committed stream frames by the real Tesseract, each expectation being what
 * the frame shows. Our own name is a nickname in all but the Xerneas frames, so `own` is null in the rest.
 */

import { afterAll, expect, test } from 'vitest';
import { ocr, type Line } from '../../core/ocr.mts';
import type { Image } from '../../core/png.mts';
import { useWasmEngine } from '../../core/node/test-wasm.mts';
import { type Cps, merge, readBanner, readBattle, readGetReady, unseen } from './read.mts';
import { DATA } from '../../testing/game-master.mts';
import { fixture, lowered } from './node/test-fixture.mts';

afterAll(useWasmEngine());

const read = async (name: string, rows = 0) => {
  const sighting = await readBattle(lowered(fixture(name), rows), DATA);

  return { ...sighting, moves: Object.fromEntries(sighting.moves) };
};

test.each([
  ['battle-two-unlit', 'Salamence', [3813, 4495], { 0.31: 'Hydro Pump', 0.69: 'Avalanche' }],
  ['charged-two-both', 'Entei', [3813, 4163], { 0.31: 'Hydro Pump', 0.69: 'Avalanche' }],
  ['charged-two-right', 'Entei', [3813, 4163], { 0.31: 'Hydro Pump', 0.69: 'Avalanche' }],
  ['battle-deoxys', 'Sneasel', [1434, 1465], { 0.499: 'Zap Cannon' }],
  ['charged-avalanche', 'Empoleon', [2336, 2486], { 0.499: 'Avalanche' }],
  ['charged-shadow-sneak', 'Mamoswine', [2392, 2472], { 0.499: 'Shadow Sneak' }],

  // Crunch's line runs on to x 0.89 behind Tyranitar, its centre nearer the right button than its own.
  ['battle-crunch-entei', 'Entei', [3796, 4163], { 0.499: 'Crunch' }],
  ['battle-pixel8', 'Combusken', [1387, 1487], { 0.499: 'Dark Pulse' }],
])('%s: against %s, at CPs %j, with %o', async (name, opponent, [ownCp, opponentCp], moves) => {
  expect(await read(name)).toEqual({ ...unseen(), opponent, ownCp, opponentCp, moves });
});

// Each has a CP that OCR of the whole line of names gets wrong, 3612 for 3812 or 119 for 1819, or finds no CP in.
test.each([
  ['battle-countdown-two', [3812, 3206]],
  ['battle-pixel11', [7267, 4163]],
  ['battle-pixel8-xerneas-super-effective', [4275, 4002]],
  ['battle-tap-ring', [3813, 3513]],
  ['playing-banner-pixel8-groudon', [2500, 2324]],
  ['playing-kabutops-below-bench-card', [3880, 1819]],
  ['playing-minigame-mewtwo', [4139, 4163]],
  ['playing-ready-zamazenta', [2724, 3238]],
])('%s: reads the CPs %j digit for digit', async (name, cps) => {
  const { ownCp, opponentCp } = await read(name);

  expect([ownCp, opponentCp]).toEqual(cps);
});

// The unlit `CRUNCH`, which tesseract.js reads as `cence` where the Tesseract CLI did not. A live run reads again every
// few seconds, and both engines' live misreads were gone by the next read. Pinned to the reading it gets today, so a
// crash or a different misread fails as well as one that starts reading right, to be moved up.
test('battle-crunch-salamence: misreads its one label and reads the rest', async () => {
  expect(await read('battle-crunch-salamence')).toEqual({
    ...unseen(),
    opponent: 'Salamence',
    ownCp: 3796,
    opponentCp: 4495,
    moves: {},
  });
});

// Xerneas reads as `Xemeas`, the font's `rn` run together into an `m`. OCR splits the line beneath Moonblast saying how
// effective it is, and its end, `TIVE`, is one edit from Dive: under `BLAST`, which is nearer no move, and beside the
// pair as a third.
test.each([
  ['battle-pixel8-xerneas-super-effective', { 0.69: 'Close Combat' }],
  ['charged-pixel8-xerneas-not-very-effective', { 0.31: 'Moonblast', 0.69: 'Close Combat' }],
])('%s: reads Xerneas, and no piece of how effective a move is as a move', async (name, moves) => {
  const sighting = await read(name);

  expect([sighting.own, sighting.moves]).toEqual(['Xerneas', moves]);
});

// Both sides' Mega Mewtwo Y, its name run into its CP in one line, `Mega Mewtwo ¥ CP 7267` and `CP 7267 Mega Mewtwo ¥`,
// the Y read as `¥`.
test.each([0, 8])('reads a Mega by the name the HUD gives it, beside its CP, %i rows lower', async (rows) => {
  const { own, ownCp, opponent, opponentCp } = await read('battle-pixel8-mega-mewtwo-y', rows);

  expect({ own, ownCp, opponent, opponentCp }).toEqual({
    own: 'Mega Mewtwo Y',
    ownCp: 7267,
    opponent: 'Mega Mewtwo Y',
    opponentCp: 7267,
  });
});

// Nidoran♀ and Nidoran♂ are one name folded, and no read tells them apart, so the first of them stands, as it did
// before a tie named neither.
test.each<[string, string, string | null, string | null, string]>([
  ['Mega Mewtwo CP 7267', 'CP 7267 Mega Mewtwo', null, null, 'as near Mega Mewtwo X as Y names neither'],
  ['Nidoran CP 512', 'CP 7267 Mega Mewtwo ¥', 'Nidoran♀', 'Mega Mewtwo Y', 'a pair one name folded names the first'],
])('%j and %j read as %j and %j: %s', async (own, opponent, ownName, opponentName) => {
  const image = fixture('battle-pixel8-mega-mewtwo-y');
  const line = (text: string, left: number): Line => ({ text, left, top: 0, width: 100, height: 20 });
  const sighting = await readBattle(image, DATA, () => Promise.resolve([line(own, 0), line(opponent, 450)]));

  expect([sighting.own, sighting.opponent]).toEqual([ownName, opponentName]);
});

// Two names as long as Mega Mewtwo Y leave so little sky between the panels that OCR can run both into one line: all
// but the third are lines it read in GO Battle League runs. What is read between the CPs is no part of either name:
// with it, Lugia is no longer near enough to be Lugia.
test.each([
  ['B Mega MewtwoY CP 7267 A CP 7267 Mega Mewtwo ¥', 'Mega Mewtwo Y', 'Mega Mewtwo Y'],
  ['S MegaMewtwo¥ CP 7267 [A CP7267 MegaMewtwo¥ [fy', 'Mega Mewtwo Y', 'Mega Mewtwo Y'],
  ['Lugia CP 4136 [A CP 7267 Mega Mewtwo ¥', 'Lugia', 'Mega Mewtwo Y'],
  ['CP 5627 CP 3647 Mega Swampert', null, 'Mega Swampert'],
])('reads both sides’ names off %j', async (text, own, opponent) => {
  const image = fixture('battle-pixel8-mega-mewtwo-y');
  const line: Line = { text, left: 0, top: 0, width: 2 * image.width, height: 20 };

  expect(await readBattle(image, DATA, () => Promise.resolve([line]))).toMatchObject({ own, opponent });
});

// As OCR read them in a GO Battle League run on a Pixel 11 Pro XL, left edge and width of a band twice the screen's
// width: the opponent's line begins left of the middle, sky and all.
test('gives the opponent a name whose line OCR begins left of the middle', async () => {
  const lines = [
    { text: 'cP 5987 Mega Garchomp', left: 324, top: 0, width: 366, height: 20 },
    { text: 'Zaclan', left: 16, top: 0, width: 74, height: 20 },
  ];
  const sighting = await readBattle(fixture('battle-pixel11-zacian'), DATA, () => Promise.resolve(lines));

  expect(sighting).toMatchObject({ own: 'Zacian', opponent: 'Mega Garchomp' });
});

// As OCR read them in GO Battle League runs, left edge and width of a band twice the screen's width. On a Pixel 11 Pro
// XL sky before the opponent's CP was read as `See`, one edit from Seel, and so was its `CP 3821` as `seer`. On a Pixel
// 8 Pro their CP, its first digit read as a letter, ran on from ours, which left our name nowhere near its own length.
test.each<[string, string, [text: string, left: number, width: number][]]>([
  [
    'Mega Mewtwo Y',
    'Kyurem',
    [
      [') Mega Mewtwo ¥ CP 7267 |', 0, 292],
      ['See CP 5113', 344, 174],
      ['Kyurem ,', 618, 102],
    ],
  ],
  [
    'Kyogre',
    'Salamence',
    [
      [', seer', 332, 184],
      ['Kyogre', 30, 66],
      ['CP 4107', 202, 82],
      ['Salamence', 590, 100],
    ],
  ],
  [
    'Mega Mewtwo Y',
    'Zacian',
    [
      ['S Mega Mewtwo¥ CP 7267 [nn CP S629', 0, 520],
      ['Zacian', 618, 72],
    ],
  ],
])('takes no name from the far side of a CP: %s and %s', async (own, opponent, texts) => {
  const lines = texts.map(([text, left, width]) => ({ text, left, top: 0, width, height: 20 }));
  const sighting = await readBattle(fixture('battle-pixel11-zacian'), DATA, () => Promise.resolve(lines));

  expect(sighting).toMatchObject({ own, opponent });
});

// Mega Mewtwo Y's three buttons, off a Pixel 8 Pro in a GO Battle League run: Focus Blast and Psystrike under the outer
// two, further out than a pair's, and its mega move under the raised one between them. Against Kingambit, Future Sight+
// is matched to the mega move alone, where among every move of Mewtwo's it would be Armored Mewtwo's Future Sight, one
// edit away. Against Mega Mewtwo Y, the mirror's frame above.
test.each([
  ['charged-pixel8-mega-psystrike', 'Kingambit', 4086],
  ['battle-pixel8-mega-mewtwo-y', 'Mega Mewtwo Y', 7267],
])('%s: reads the labels under a Mega’s three buttons, against %s', async (name, opponent, opponentCp) => {
  expect(await read(name)).toEqual({
    ...unseen(),
    own: 'Mega Mewtwo Y',
    opponent,
    ownCp: 7267,
    opponentCp,
    moves: { 0.214: 'Focus Blast', 0.499: 'Future Sight+', 0.783: 'Psystrike' },
  });
});

// Off a Pixel 11 Pro XL in a GO Battle League run, each with a label whose line OCR begins far to its left. Placed by
// that end, Psystrike is under the mega move's button, and Behemoth Blade under one only a Mega has, 0.214.
test.each([
  ['battle-pixel11-mega-psystrike', 'Mega Mewtwo Y', { 0.214: 'Focus Blast', 0.783: 'Psystrike' }],
  ['battle-pixel11-zacian', 'Zacian', { 0.31: 'Behemoth Blade', 0.69: 'Close Combat' }],
])('%s: reads the labels of %s under their own buttons', async (name, own, moves) => {
  const sighting = await read(name);

  expect(sighting.own).toBe(own);
  expect(sighting.moves).toMatchObject(moves);
});

// As OCR read our Mega's name in 5 of 86 recorded battles, a streak of light crossing the start of it.
test('reads the labels under a Mega’s buttons with its name read as its base form’s', async () => {
  const misread = async (image: Image) =>
    (await ocr(image)).map((line) => ({ ...line, text: line.text.replace(/Mega (?=Mewtwo)/g, '') }));
  const { own, moves } = await readBattle(fixture('battle-pixel8-mega-mewtwo-y'), DATA, misread);

  expect(own).toBe('Mewtwo');
  expect(Object.fromEntries(moves)).toEqual({ 0.214: 'Focus Blast', 0.783: 'Psystrike' });
});

test('a frame with no labels reads none, rather than reading its artwork as moves', async () => {
  expect(await read('playing-minigame-kyogre-great')).toEqual({
    ...unseen(),
    opponent: 'Entei',
    ownCp: 3813,
    opponentCp: 4163,
    moves: {},
  });
});

test('the shield prompt, which hides the HUD, reads nothing', async () => {
  expect(await read('shield-glaceon')).toEqual({ ...unseen(), moves: {} });
});

/** No CP read yet of either side, as a battle begins. */
const noCps = (): Cps => ({ own: new Map(), opponent: new Map() });

test('a read keeps what earlier reads found, bar labels of the other layout', () => {
  const entei = {
    ...unseen(),
    opponent: 'Entei',
    opponentCp: 4163,
    opponentTypes: ['Fire'],
    moves: new Map([[0.499, 'Crunch']]),
  };
  const cps = noCps();
  const seen = merge(unseen(), entei, cps);

  expect(merge(seen, { ...unseen(), ownCp: 3796, moves: new Map([[0.31, 'Crunch']]) }, cps)).toEqual({
    ...unseen(),
    opponent: 'Entei',
    ownCp: 3796,
    opponentCp: 4163,
    opponentTypes: ['Fire'],
    moves: new Map([[0.31, 'Crunch']]),
  });
  expect(merge(seen, { ...unseen(), opponent: 'Moltres' }, cps).moves, 'a read of no labels').toEqual(seen.moves);
});

/**
 * Each side's reads, by the name standing and the CP read, or null for one that went unread, and the CP held after
 * each. Necrozma's and Conkeldurr's were misread so live, the same way twice running.
 */
test.each<[string, [name: string | null, cp: number | null, taken: number | null][]]>([
  [
    'one misread, the same way again too',
    [
      ['Necrozma', 4634, 4634],
      ['Necrozma', 4634, 4634],
      ['Necrozma', 4434, 4634],
      ['Necrozma', null, 4634],
      ['Necrozma', 4434, 4634],
      ['Necrozma', 4634, 4634],
    ],
  ],
  [
    'a first read gone wrong, until it is read right twice',
    [
      ['Conkeldurr', 2488, 2488],
      ['Conkeldurr', 3488, 2488],
      ['Conkeldurr', 3488, 3488],
    ],
  ],
  [
    'one that has changed, by the third read of the new one',
    [
      ...Array.from({ length: 9 }, (): [string, number, number] => ['Aegislash', 2499, 2499]),
      ['Aegislash', 1500, 2499],
      ['Aegislash', 1500, 2499],
      ['Aegislash', 1500, 1500],
    ],
  ],
  [
    'another Pokémon at once, and the one before as it comes back',
    [
      ['Necrozma', 4634, 4634],
      ['Necrozma', 4634, 4634],
      ['Zacian', null, null],
      ['Zacian', 5629, 5629],
      ['Necrozma', 4434, 4634],
    ],
  ],
  [
    'one of no name, whose every CP can be another’s, and at once as its name is read',
    [
      [null, 4139, 4139],
      [null, null, 4139],
      [null, 2458, 2458],
      ['Dragonite', 3814, 3814],
    ],
  ],
])('a CP: %s', (_, reads) => {
  const cps = noCps();
  let seen = unseen();

  for (const [name, cp, taken] of reads) {
    seen = merge(
      name === null ? seen : { ...seen, own: name, opponent: name },
      { ...unseen(), ownCp: cp, opponentCp: cp },
      cps,
    );

    expect([seen.ownCp, seen.opponentCp]).toEqual([taken, taken]);
  }
});

// The name's `Mega` lost to a streak of light, as Tesseract read it on five recorded frames.
test('a Mega read by the name of its base form alone is still the Mega', () => {
  const mega = { ...unseen(), own: 'Mega Mewtwo Y', opponent: 'Primal Kyogre' };
  const base = { ...unseen(), own: 'Mewtwo', opponent: 'Kyogre' };

  expect(merge(mega, base, noCps())).toEqual(mega);
  expect(merge(base, mega, noCps()), 'named in full after it').toEqual(mega);
  expect(merge(mega, { ...unseen(), own: 'Mew', opponent: 'Groudon' }, noCps()), 'another species').toEqual({
    ...unseen(),
    own: 'Mew',
    opponent: 'Groudon',
  });
});

// The mega move's button is where one move's is across, so a label read there alone could be either layout's.
test('a read under a Mega’s three keeps the labels of its other buttons, and drops those of the pair', () => {
  const pair = { ...unseen(), moves: new Map([[0.31, 'Crunch']]) };
  const three = { ...unseen(), moves: new Map([[0.214, 'Focus Blast']]) };

  expect(merge(pair, { ...unseen(), moves: new Map([[0.783, 'Psystrike']]) }, noCps()).moves).toEqual(
    new Map([[0.783, 'Psystrike']]),
  );
  expect(merge(three, { ...unseen(), moves: new Map([[0.783, 'Psystrike']]) }, noCps()).moves).toEqual(
    new Map([
      [0.214, 'Focus Blast'],
      [0.783, 'Psystrike'],
    ]),
  );
  expect(merge(three, { ...unseen(), moves: new Map([[0.499, 'Crunch']]) }, noCps()).moves, 'the middle alone').toEqual(
    new Map([
      [0.214, 'Focus Blast'],
      [0.499, 'Crunch'],
    ]),
  );
  expect(merge(pair, { ...unseen(), moves: new Map([[0.499, 'Crunch']]) }, noCps()).moves, 'the middle alone').toEqual(
    new Map([[0.499, 'Crunch']]),
  );
});

const banner = (name: string, sides: { own: string | null; opponent: string | null }) =>
  readBanner(fixture(name), DATA, sides);

// Swampert against Quaquaval: Quaquaval's banner names its move, Swampert's is our own, and a mirror says nothing of
// whose it was. Golem's Stone Edge read as `Golem usedlistras`, which is no move of Golem's. Groudon's is on a Pixel 8
// Pro at night, its band placed by the banner's own anchor: pinned to the top, it missed the lettering. Ursaluna's and
// Gardevoir's are from a GO Battle League set off a Pixel 4 XL on 2026-11-06, where the pill was drawn higher, above
// the band the others are read in, which held only sky.
test.each([
  ['playing-banner-ursaluna', { own: 'Zamazenta', opponent: 'Ursaluna' }, 'Fire Punch'],
  ['playing-banner-gardevoir', { own: 'Kyogre', opponent: 'Gardevoir' }, 'Dazzling Gleam'],
  ['playing-banner-quaquaval', { own: 'Swampert', opponent: 'Quaquaval' }, 'Aqua Jet'],
  ['playing-banner-swampert', { own: 'Swampert', opponent: 'Quaquaval' }, null],
  ['playing-banner-quaquaval', { own: 'Quaquaval', opponent: 'Quaquaval' }, null],
  ['playing-banner-quaquaval', { own: 'Swampert', opponent: null }, null],
  ['other-banner-golem', { own: 'Gengar', opponent: 'Golem' }, null],
  ['playing-banner-pixel8-groudon', { own: 'Moltres', opponent: 'Groudon' }, 'Solar Beam'],
])('reads the move %s names, against %j', async (name, sides, move) => {
  expect(await banner(name, sides)).toBe(move);
});

// `stream.mts` frees a frame two frames after yielding it, which can be while the first band's OCR is still running.
test('reads the second band off a frame freed while the first is read', async () => {
  const frame = fixture('playing-banner-quaquaval');
  const lines = ['Swampert used Hydro Cannon!', 'Quaquaval used Aqua Jet!'];

  const readLine = () => {
    if (lines.length === 2) {
      (frame.data.buffer as ArrayBuffer).transfer();
    }

    return Promise.resolve(lines.shift() ?? null);
  };

  expect(await readBanner(frame, DATA, { own: 'Swampert', opponent: 'Quaquaval' }, readLine)).toBe('Aqua Jet');
});

// `Get Ready!` in the pill the banner is drawn in: higher on a Pixel 4 XL in GO Battle League on 2026-11-08, over
// bright cloud too, and lower on a Pixel 8 Pro. Not the opponent's banners, nor a minigame's lead-in or bubbles.
test.each([
  ['playing-ready-zamazenta', true],
  ['playing-ready-cloud', true],
  ['playing-ready-pixel8-palkia', true],
  ['playing-banner-ursaluna', false],
  ['playing-banner-quaquaval', false],
  ['playing-banner-pixel8-charizard', false],
  ['playing-minigame-ready', false],
  ['playing-minigame-pixel8-fly', false],
])('reads whether %s shows Get Ready!', async (name, ready) => {
  expect(await readGetReady(fixture(name))).toBe(ready);
});

/**
 * A label line read off the labels' band of `image`, centred under the button at `x` across the screen: the band starts
 * 0.05 in and is scaled up three times, and a label is placed by its left edge and a letter of 0.022 a character.
 */
const label = (image: { width: number }, text: string, x: number): Line => {
  const width = text.length * 0.022;

  return { text, left: (x - width / 2 - 0.05) * image.width * 3, top: 0, width: width * image.width * 3, height: 30 };
};

// The labels a Pixel 8 Pro showed under Palkia in Origin Forme, whose Spacial Rend comes with the form rather than from
// its pools: unmatched, Palkia was weighed as having Aqua Tail alone against a Dragonite.
test("reads a move the species' form change hands over", async () => {
  const image = fixture('battle-pixel8');
  const bands = [[], [label(image, 'SPACIAL REND', 0.31), label(image, 'AQUA TAIL', 0.69)]];
  const sighting = await readBattle(image, DATA, () => Promise.resolve(bands.shift() ?? []), 'Palkia');

  expect(Object.fromEntries(sighting.moves)).toEqual({ 0.31: 'Spacial Rend', 0.69: 'Aqua Tail' });
});

// Gengar's `SLUDGE BOMB` read short as `SLUDGE B`, which was nearer Sludge than Sludge Bomb among every charged move.
// Among Gengar's own it is nearer none, and so leaves the label read before it standing.
test("matches a label among our species' moves only, where it is known", async () => {
  const image = fixture('battle-gengar-label-short');
  const short = await readBattle(image, DATA);
  const before = { ...unseen(), own: 'Gengar', moves: new Map([[0.499, 'Sludge Bomb']]) };

  expect(short.own).toBe('Gengar');
  expect(short.moves).toEqual(new Map());
  expect(merge(before, short, noCps()).moves).toEqual(new Map([[0.499, 'Sludge Bomb']]));
});

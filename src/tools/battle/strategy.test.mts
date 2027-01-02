/**
 * The choice of move against the tests' game master, on the pairings the committed footage holds: Kyogre's Hydro Pump
 * and Avalanche, against the Entei and the Salamence it met.
 */

import { expect, test } from 'vitest';
import type { Meta } from './meta.mts';
import {
  activeOf,
  beforeFainting,
  bestButton,
  bestLit,
  chargedOf,
  clearerOf,
  counterOf,
  damage,
  formsOf,
  formsWith,
  likeliest,
  nextOut,
  refugeOf,
  resisterOf,
  type Shown,
  stripperOf,
  threatened,
  typesOf,
  worth,
} from './strategy.mts';
import { DATA } from '../../testing/game-master.mts';
import { cards, metaOf } from './test-helpers.mts';

const KYOGRE = new Map([
  [0.31, 'Hydro Pump'],
  [0.69, 'Avalanche'],
]);

/** Two moves of a type and a power, Ice Beam costing 55 and Avalanche 45. */
const GLACEON = new Map([
  [0.31, 'Ice Beam'],
  [0.69, 'Avalanche'],
]);

test('a species has every typing its forms have', () => {
  expect(typesOf(DATA, { species: 'Kyogre' })).toEqual([['Water']]);
  expect(typesOf(DATA, { species: 'Salamence' })).toEqual([['Dragon', 'Flying']]);
  expect(typesOf(DATA, { species: 'Marowak' }), 'an Alolan Marowak is Fire and Ghost').toEqual([
    ['Fire', 'Ghost'],
    ['Ground'],
  ]);
  expect(typesOf(DATA, { species: null })).toEqual([]);
});

test('the types its icons show narrow a species to its forms that have them', () => {
  expect(typesOf(DATA, { species: 'Marowak', types: ['Ghost', 'Fire'] }), 'in either order').toEqual([
    ['Fire', 'Ghost'],
  ]);
  expect(typesOf(DATA, { species: 'Marowak', types: ['Ground'] })).toEqual([['Ground']]);
  expect(typesOf(DATA, { species: 'Marowak', types: ['Fire'] }), 'one of two read, which no form is').toEqual([
    ['Fire', 'Ghost'],
    ['Ground'],
  ]);
});

test('damage is power, times STAB, times what each of the defender’s types makes of it', () => {
  const kyogre = formsOf(DATA, { species: 'Kyogre' });

  expect(damage(DATA, 'Hydro Pump', kyogre, [['Fire']])).toBeCloseTo(130 * 1.2 * 1.6);
  expect(damage(DATA, 'Avalanche', kyogre, [['Dragon', 'Flying']])).toBeCloseTo(90 * 1.6 * 1.6);
  expect(damage(DATA, 'Avalanche', [], []), 'unknowns are neutral').toBe(90);
  expect(damage(DATA, 'Not A Move', [], [])).toBe(0);
  expect(
    damage(DATA, 'Stone Edge', formsOf(DATA, { species: 'Tyranitar' }), typesOf(DATA, { species: 'Moltres' })),
    'Rock into a Galarian Moltres, Dark and Flying, rather than 2.56× into a Kantonian one',
  ).toBeCloseTo(100 * 1.2 * 1.6);
});

/** One name for a move of each of several types: `combat` has the first of them, a Fire Weather Ball. */
test.each<[string, Shown, string, number, string]>([
  ['Weather Ball', { species: 'Politoed' }, 'Entei', 60 * 1.2 * 1.6, 'Water, as a Politoed has it'],
  ['Weather Ball', { species: 'Abomasnow' }, 'Entei', 60 * 1.2 * 0.625, 'Ice, as an Abomasnow has it'],
  ['Weather Ball', { species: 'Ninetales', types: ['Fire'] }, 'Entei', 60 * 1.2 * 0.625, 'Fire off the type icons'],
  ['Weather Ball', { species: 'Ninetales' }, 'Kyurem', 60 * 1.2, 'Fire or Ice, and Ice into a Dragon and Ice type'],
  ['Techno Blast', { species: 'Genesect' }, 'Entei', 120 * 0.625, 'any of five types, Fire or Ice the worst of them'],
])('%s from %o into %s is %d: %s', (move, own, opponent, hit) => {
  expect(damage(DATA, move, formsOf(DATA, own), typesOf(DATA, { species: opponent }))).toBeCloseTo(hit);
});

test('an opponent’s move is feared for each type its form can have it in', () => {
  const entei = { species: 'Entei' };
  const scizor = { species: 'Scizor' };
  const venusaur = { species: 'Venusaur' };
  const politoed = { species: 'Politoed' };
  const genesect = { species: 'Genesect' };
  const politoedRun = metaOf('Politoed', ['Weather Ball']);

  expect(threatened(DATA, entei, politoed, politoedRun), 'a Water one into Entei').toBe(true);
  expect(threatened(DATA, scizor, politoed, politoedRun), 'no Fire one into Scizor').toBe(false);
  expect(
    resisterOf(
      DATA,
      cards(['Venusaur', 'Lanturn']),
      0,
      venusaur,
      new Set(),
      genesect,
      new Set(),
      metaOf('Genesect', ['Techno Blast']),
    ),
    'a Fire one and an Ice one, named once',
  ).toEqual({
    slot: 1,
    move: 'Techno Blast',
    cost: 55,
    why: "Lanturn resists it, and nothing of Genesect's is super effective",
  });
});

test('a counter is found by the type its form has a move in', () => {
  const party = [
    ...cards(['Scizor']),
    { species: 'Politoed', cp: null, moves: { fast: 'Mud Shot', charged: ['Weather Ball', 'Blizzard'] } },
  ];

  expect(
    counterOf(
      DATA,
      party,
      0,
      { species: 'Scizor' },
      new Set(),
      { species: 'Entei' },
      metaOf('Entei', ['Flamethrower']),
    ),
  ).toEqual({
    slot: 1,
    why: "Scizor is hit super effectively; Weather Ball is, and nothing of Entei's is",
  });
});

test('the best button is the move worth the most per energy against this opponent', () => {
  const kyogre = formsOf(DATA, { species: 'Kyogre' });

  expect(bestButton(DATA, KYOGRE, kyogre, typesOf(DATA, { species: 'Entei' }))?.x, 'Hydro Pump into Entei').toBe(0.31);
  expect(bestButton(DATA, KYOGRE, kyogre, typesOf(DATA, { species: 'Salamence' }))?.x, 'Avalanche into Salamence').toBe(
    0.69,
  );
  expect(bestButton(DATA, KYOGRE, [], [])?.x, 'Avalanche on power alone, 2 per energy to Hydro Pump’s 1.73').toBe(0.69);
});

// Mega Mewtwo Y's three buttons, its mega move Future Sight+ the middle one.
test('a Mega’s three buttons are weighed alike, and none is chosen while one has no move read', () => {
  const mewtwo = formsOf(DATA, { species: 'Mega Mewtwo Y' });
  const melmetal = typesOf(DATA, { species: 'Melmetal' });
  const three = new Map([
    [0.214, 'Focus Blast'],
    [0.499, 'Future Sight+'],
    [0.783, 'Psystrike'],
  ]);

  expect(bestButton(DATA, three, mewtwo, melmetal)?.x, 'Focus Blast into Melmetal').toBe(0.214);
  expect(bestButton(DATA, three, mewtwo, [])?.x, 'Psystrike on power alone').toBe(0.783);
  expect(bestButton(DATA, new Map([...three].filter(([x]) => x !== 0.499)), mewtwo, melmetal)).toBeUndefined();
});

/** The move `bestButton` holds for, by name, with `left` and `right` under the pair of buttons. */
const heldFor = (own: Shown, opponent: Shown, [left, right]: readonly [string, string], { lastHit = false } = {}) => {
  const moves = new Map([
    [0.31, left],
    [0.69, right],
  ]);
  const pick = bestButton(DATA, moves, formsOf(DATA, own), typesOf(DATA, opponent), { lastHit });

  return pick && moves.get(pick.x);
};

/**
 * The user's Ultra League team. Its Snorlax and Melmetal threw Body Slam and Dynamic Punch at unshielded opponents as
 * they lit, rather than hold for Earthquake and Hyper Beam.
 */
test('with no shield to bait, the move held for is the one worth the most per energy', () => {
  const snorlax = ['Earthquake', 'Body Slam'] as const;
  const melmetal = ['Hyper Beam', 'Dynamic Punch'] as const;

  expect(heldFor({ species: 'Snorlax' }, { species: 'Garchomp' }, snorlax), '1.95 per energy to 1.85').toBe(
    'Body Slam',
  );
  expect(heldFor({ species: 'Snorlax' }, { species: null }, snorlax), 'against an opponent not read').toBe('Body Slam');
  expect(heldFor({ species: 'Snorlax' }, { species: 'Ampharos' }, snorlax), 'super effective, 2.95 to 1.95').toBe(
    'Earthquake',
  );
  expect(heldFor({ species: 'Snorlax' }, { species: 'Giratina' }, snorlax), 'Body Slam doubly resisted, 0.76').toBe(
    'Earthquake',
  );
  expect(heldFor({ species: 'Melmetal' }, { species: 'Garchomp' }, melmetal), '2 per energy to 1.88').toBe(
    'Dynamic Punch',
  );
  expect(heldFor({ species: 'Melmetal' }, { species: 'Sylveon' }, melmetal), 'Fighting resisted, 1.25 to 1.88').toBe(
    'Hyper Beam',
  );
});

test('a move that lowers our defense gives way to one within 10 energy and worth more than 0.7 of it per energy', () => {
  const moltres = { species: 'Moltres', types: ['Dark', 'Flying'] };
  const fly = new Map([
    [0.31, 'Fly'],
    [0.69, 'Brave Bird'],
  ]);
  const machamp = formsOf(DATA, { species: 'Machamp' });
  const combat = new Map([
    [0.31, 'Close Combat'],
    [0.69, 'Rock Slide'],
  ]);

  expect(
    bestButton(DATA, fly, formsOf(DATA, moltres), []),
    'Fly, 2.13 per energy, 0.75 of Brave Bird’s 2.84 and 10 cheaper',
  ).toEqual({ x: 0.31, bait: false, why: 'Brave Bird lowers our defense; Fly is worth 75% of it per energy' });
  expect(bestButton(DATA, fly, formsOf(DATA, moltres), [], { lastHit: true })?.x, 'on our last hit').toBe(0.69);
  expect(bestButton(DATA, combat, machamp, [])?.x, 'Close Combat, 2.67 to Rock Slide’s 1.67, 0.63 of it').toBe(0.31);
  expect(
    bestButton(
      DATA,
      new Map([
        [0.31, 'Wild Charge'],
        [0.69, 'Thunderbolt'],
      ]),
      formsOf(DATA, { species: 'Raikou' }),
      [],
      { bait: true },
    ),
    'Raikou’s Thunderbolt, 0.74 of Wild Charge per energy, and Wild Charge saving only 10 as the bait',
  ).toEqual({
    x: 0.69,
    bait: false,
    why: 'Wild Charge lowers our defense; Thunderbolt is worth 74% of it per energy; not baiting: Wild Charge costs only 10 less than Thunderbolt',
  });
});

/**
 * Battle 2 of a Master League set on a Pixel 8 Pro, 2026-10-29, in which Xerneas threw Moonblast at Regigigas twice.
 */
test('Xerneas throws Close Combat at a Regigigas, 3.56 per energy to Moonblast’s 2.16', () => {
  const xerneas = new Map([
    [0.31, 'Moonblast'],
    [0.69, 'Close Combat'],
  ]);
  const own = formsOf(DATA, { species: 'Xerneas' });
  const regigigas = typesOf(DATA, { species: 'Regigigas' });

  expect(bestButton(DATA, xerneas, own, regigigas, { bait: true }), 'the cheaper, and the bait').toEqual({
    x: 0.69,
    bait: true,
  });
  expect(bestButton(DATA, xerneas, own, regigigas), 'with no shield to bait').toEqual({ x: 0.69, bait: false });
});

test('of two worth as much per energy, the cheaper is held for, whatever the last bit of the arithmetic says', () => {
  const cryogonal = new Map([
    [0.31, 'Aurora Beam'],
    [0.69, 'Water Pulse'],
  ]);
  const own = formsOf(DATA, { species: 'Cryogonal' });
  const tusk = typesOf(DATA, { species: 'Great Tusk' });

  expect(worth(DATA, 'Water Pulse', own, tusk) / 50, 'the floats split the tie for Aurora Beam').toBeLessThan(
    worth(DATA, 'Aurora Beam', own, tusk) / 60,
  );
  expect(
    bestButton(DATA, cryogonal, own, tusk)?.x,
    'Water Pulse, 128 for 50, over Aurora Beam, 153.6 for 60: 2.56 each',
  ).toBe(0.69);
});

test('a move whose energy is not known is worth nothing per energy', () => {
  const unknown = new Map([
    [0.31, 'Not A Move'],
    [0.69, 'Body Slam'],
  ]);

  expect(bestButton(DATA, unknown, [], [])?.x).toBe(0.69);
});

test('a move is worth its damage, moved by the stat stages it may change as if each touched one more hit', () => {
  expect(worth(DATA, 'Rock Slide', [], []), 'no stages').toBe(75);
  expect(
    worth(DATA, 'Ancient Power', [], []),
    'a tenth of a chance at +1 attack, its +1 defense uncounted',
  ).toBeCloseTo(60 * 1.025);
  expect(worth(DATA, 'Wrap', [], []), 'their defense −1 every time').toBeCloseTo(70 * 1.25);
  expect(worth(DATA, 'Rock Tomb', [], []), 'their attack −1 left out').toBe(75);
  expect(worth(DATA, 'Overheat', [], []), 'our attack −2 every time').toBeCloseTo((130 * 2) / 3);
  expect(worth(DATA, 'Close Combat', [], []), 'our defense −2 left to `bestButton`').toBe(100);
  expect(worth(DATA, 'Superpower', [], []), 'its attack −1 counted, its defense −1 not').toBeCloseTo(85 * 0.8);
  expect(worth(DATA, 'Not A Move', [], [])).toBe(0);
});

test('the best button counts what a move does to either side’s stats as well as the damage', () => {
  const wrap = new Map([
    [0.31, 'Wrap'],
    [0.69, 'Rock Slide'],
  ]);
  const fire = new Map([
    [0.31, 'Overheat'],
    [0.69, 'Flamethrower'],
  ]);

  expect(bestButton(DATA, wrap, [], [])?.x, 'Wrap, 70 and their defense −1, over Rock Slide’s 75').toBe(0.31);
  expect(bestButton(DATA, fire, [], [])?.x, 'Flamethrower, 90, over an Overheat that leaves ours −2 to attack').toBe(
    0.69,
  );
});

test('the best button leaves out a drop to the opponent’s attack, which this hit is no measure of', () => {
  const tomb = new Map([
    [0.31, 'Rock Tomb'],
    [0.69, 'Power Gem'],
  ]);
  const dewgong = new Map([
    [0.31, 'Water Pulse'],
    [0.69, 'Icy Wind'],
  ]);
  const own = formsOf(DATA, { species: 'Dewgong' });

  expect(bestButton(DATA, tomb, [], [])?.x, 'Power Gem’s 85 over Rock Tomb’s 75').toBe(0.69);
  expect(bestButton(DATA, dewgong, own, [])?.x, 'Water Pulse, 96 for 50, over Icy Wind, 72 for 45').toBe(0.31);
});

test('on our last hit, a move’s stages on our attack count for nothing, and those on their defense still count', () => {
  const lastHit = { lastHit: true };
  const fire = new Map([
    [0.31, 'Overheat'],
    [0.69, 'Flamethrower'],
  ]);

  expect(worth(DATA, 'Overheat', [], [], lastHit), 'no next throw for our attack −2 to cost').toBe(130);
  expect(worth(DATA, 'Ancient Power', [], [], lastHit), 'nor for our attack +1 to help').toBe(60);
  expect(worth(DATA, 'Wrap', [], [], lastHit), 'their defense −1 lasts on them').toBeCloseTo(70 * 1.25);
  expect(bestButton(DATA, fire, [], [], lastHit)?.x, 'Overheat, 130 to 90').toBe(0.31);
});

test('the slot out is the first not fainted whose species can hold the moves read', () => {
  const party = ['Latias', 'Mamoswine', 'Giratina'];
  const none = new Set<number>();

  expect(activeOf(DATA, cards(party), none, []), 'the lead, before anything is read').toBe(0);
  expect(activeOf(DATA, cards(party), new Set([0]), []), 'the first of the rest after a faint').toBe(1);
  expect(activeOf(DATA, cards(party), none, ['Avalanche']), 'Latias cannot hold Avalanche; Mamoswine can').toBe(1);
  expect(activeOf(DATA, cards(party), none, ['Shadow Sneak'])).toBe(2);
  expect(
    activeOf(DATA, cards(['Latias', 'Palkia']), none, ['Spacial Rend']),
    'Origin Forme Palkia’s, with the form',
  ).toBe(1);
  expect(activeOf(DATA, cards([null, 'Mamoswine']), none, ['Shadow Sneak']), 'an unread card cannot be ruled out').toBe(
    0,
  );
  expect(activeOf(DATA, cards(party), none, ['Hydro Pump']), 'none of them').toBe(undefined);
  expect(activeOf(DATA, cards(party), new Set([0, 1, 2]), [])).toBe(undefined);
  expect(activeOf(DATA, cards([]), none, []), 'a run started mid-battle, past the party screen').toBe(undefined);
});

test('ours is threatened unless none of the opponent’s charged moves is super effective', () => {
  expect(threatened(DATA, { species: 'Latias' }, { species: 'Glaceon' }), 'Avalanche into Dragon').toBe(true);
  expect(threatened(DATA, { species: 'Giratina' }, { species: 'Sneasel' }), 'Foul Play into Ghost').toBe(true);
  expect(threatened(DATA, { species: 'Kyogre' }, { species: 'Entei' }), 'nothing of Entei’s beats Water').toBe(false);
  expect(threatened(DATA, { species: 'Latias' }, { species: 'Entei' })).toBe(false);
  expect(threatened(DATA, { species: null }, { species: 'Entei' }), 'our species unknown').toBe(true);
  expect(threatened(DATA, { species: 'Kyogre' }, { species: null }), 'theirs unknown').toBe(true);
  expect(threatened(DATA, { species: 'Marowak' }, { species: 'Entei' }), 'Solar Beam into a Kantonian Marowak').toBe(
    true,
  );
});

test.each<[string, string[] | null, boolean, string]>([
  ['Moltres', null, true, 'a Galarian one’s Payback into Psychic'],
  ['Moltres', ['Dark', 'Flying'], true, 'a Galarian one’s Payback into Psychic'],
  ['Moltres', ['Fire', 'Flying'], false, 'nothing of a Kantonian one’s beats Psychic'],
  ['Marowak', ['Fire', 'Ghost'], true, 'an Alolan one’s Shadow Ball into Psychic'],
  ['Marowak', ['Ground'], false, 'nothing of a Kantonian one’s beats Psychic'],
  ['Moltres', ['Fire'], true, 'a typing no form has, which narrows nothing'],
])('Mewtwo against %s shown as %j is threatened: %s, %s', (opponent, types, threat) => {
  expect(threatened(DATA, { species: 'Mewtwo', types: ['Psychic'] }, { species: opponent, types })).toBe(threat);
});

test('while baiting, the cheapest move is best whatever it hits for', () => {
  const kyogre = formsOf(DATA, { species: 'Kyogre' });
  const entei = typesOf(DATA, { species: 'Entei' });

  expect(bestButton(DATA, KYOGRE, kyogre, entei)?.x, 'Hydro Pump into Entei once its shields are gone').toBe(0.31);
  expect(
    bestButton(DATA, KYOGRE, kyogre, entei, { bait: true })?.x,
    'Avalanche, 45 to Hydro Pump’s 75, while they are up',
  ).toBe(0.69);
  expect(
    bestButton(DATA, new Map([[0.499, 'Hydro Pump']]), kyogre, entei, { bait: true })?.x,
    'one move baits too',
  ).toBe(0.499);
  expect(bestButton(DATA, KYOGRE, kyogre, entei, { bait: true }), 'Avalanche saves 30').toEqual({
    x: 0.69,
    bait: true,
  });
});

test('a bait saving no more than `BAIT_SAVES` is not thrown, the move worth the most per energy going instead', () => {
  const togekiss = new Map([
    [0.31, 'Ancient Power'],
    [0.69, 'Flamethrower'],
  ]);

  expect(
    bestButton(DATA, togekiss, formsOf(DATA, { species: 'Togekiss' }), typesOf(DATA, { species: 'Scizor' }), {
      bait: true,
    }),
    'Ancient Power, 45, saves only 10 on Flamethrower, 55 and 2.56× into Scizor',
  ).toEqual({ x: 0.69, bait: false, why: 'not baiting: Ancient Power costs only 10 less than Flamethrower' });
  expect(
    bestButton(
      DATA,
      new Map([
        [0.31, 'Night Slash'],
        [0.69, 'Trailblaze'],
      ]),
      [],
      [],
      { bait: true },
    ),
    'Night Slash, 35, saves 10 on Trailblaze, 45, too',
  ).toMatchObject({ x: 0.69, bait: false });
  expect(
    bestButton(DATA, togekiss, formsOf(DATA, { species: 'Togekiss' }), typesOf(DATA, { species: 'Charizard' }), {
      bait: true,
    }),
    'Ancient Power, 2.56× into Charizard, is the bait and the move worth the most',
  ).toEqual({ x: 0.31, bait: true });
  expect(
    bestButton(
      DATA,
      new Map([
        [0.31, 'Moonblast'],
        [0.69, 'Meteor Mash'],
      ]),
      formsOf(DATA, { species: 'Clefable' }),
      [],
      { bait: true },
    ),
    'Meteor Mash, 2.22 to Moonblast’s 2.16, is the bait and the move worth the most per energy, though it saves 5',
  ).toEqual({ x: 0.69, bait: true });
});

/**
 * A Garchomp mirror, Sand Tomb, 45 energy, baiting for Outrage, 60 and 3.52 per energy into a Dragon to Sand Tomb's
 * 1.83: held by Outrage's button until it lights beside Sand Tomb's, and thrown then.
 */
test.each<[string, string, readonly number[], { bait?: boolean; mirror?: string }, object]>([
  [
    'in a mirror, a bait lit alone is held for the move it stands in for',
    'Sand Tomb',
    [0.31],
    { bait: true, mirror: 'Garchomp' },
    { x: 0.69, bait: false, held: 0.31, why: 'a Garchomp mirror counts our energy' },
  ],
  [
    'in a mirror, the move a bait stands in for is held for with nothing lit',
    'Sand Tomb',
    [],
    { bait: true, mirror: 'Garchomp' },
    { x: 0.69, bait: false, held: 0.31, why: 'a Garchomp mirror counts our energy' },
  ],
  [
    'in a mirror, a bait goes once the move it stands in for lights beside it',
    'Sand Tomb',
    [0.31, 0.69],
    { bait: true, mirror: 'Garchomp' },
    { x: 0.31, bait: true, why: 'bait, Outrage lit beside it' },
  ],
  ['out of a mirror, a bait lit alone goes at once', 'Sand Tomb', [0.31], { bait: true }, { x: 0.31, bait: true }],
  [
    'in a mirror where `BAIT_SAVES` rules out baiting, Earth Power saving 10, the move worth the most goes',
    'Earth Power',
    [0.31],
    { bait: true, mirror: 'Garchomp' },
    { x: 0.69, bait: false, why: 'not baiting: Earth Power costs only 10 less than Outrage' },
  ],
  [
    'in a mirror with no shield left to bait, the move worth the most per energy goes',
    'Sand Tomb',
    [0.31],
    { mirror: 'Garchomp' },
    { x: 0.69, bait: false },
  ],
])('%s', (_, cheap, lit, options, pick) => {
  const garchomp = { species: 'Garchomp' };
  const moves = new Map([
    [0.31, cheap],
    [0.69, 'Outrage'],
  ]);

  expect(bestButton(DATA, moves, formsOf(DATA, garchomp), typesOf(DATA, garchomp), { ...options, lit })).toEqual(pick);
});

test('a mirror of a species beginning with a vowel is told as an', () => {
  expect(
    bestButton(DATA, KYOGRE, formsOf(DATA, { species: 'Entei' }), typesOf(DATA, { species: 'Entei' }), {
      bait: true,
      mirror: 'Entei',
      lit: [0.69],
    }),
  ).toEqual({ x: 0.31, bait: false, held: 0.69, why: 'an Entei mirror counts our energy' });
});

test.each<[(string | null)[], number[], string, number | undefined, string]>([
  [['Latias', 'Mamoswine', 'Giratina'], [0], 'Glaceon', 1, 'none safe from Glaceon; Mamoswine hits hardest'],
  [['Tyranitar', 'Giratina', 'Kyogre'], [0], 'Salamence', 2, 'Kyogre the one Salamence cannot hit hard'],
  [['Tyranitar', 'Giratina', 'Kyogre'], [0], 'Entei', 2, 'both safe from Entei; Kyogre hits hardest'],
  [['Kyogre', null, 'Giratina'], [0], 'Entei', 2, 'a named safe card ahead of an unread one'],
  [['Tyranitar', 'Kyogre', 'Tyranitar'], [0], 'Moltres', 2, 'Stone Edge into either Moltres beats Hydro Pump'],
  [
    ['Swampert', 'Charizard', 'Mamoswine'],
    [0],
    'Quaquaval',
    2,
    'High Horsepower beats Fire Blast; a purified one’s Return, 130 for either, decides nothing',
  ],
  [['Kyogre', 'Tyranitar', 'Giratina'], [0, 1, 2], 'Entei', undefined, 'nobody left'],
])('after a faint, %o less %o against %s sends in slot %s: %s', (party, fainted, opponent, slot) => {
  expect(nextOut(DATA, cards(party), new Set(fainted), { species: opponent })?.slot).toBe(slot);
});

test.each<[(string | null)[], number[], string, string]>([
  [['Kyogre', 'Tyranitar', 'Giratina'], [0, 1], 'Entei', 'the last left'],
  [['Tyranitar', 'Giratina', 'Kyogre'], [0], 'Salamence', "the only one safe from Salamence's moves"],
  [['Tyranitar', 'Giratina', 'Kyogre'], [0], 'Entei', "safe from Entei's moves, and hits hardest (Hydro Pump)"],
  [['Latias', 'Mamoswine', 'Giratina'], [0], 'Glaceon', "none safe from Glaceon's moves; hits hardest (Stone Edge)"],
  [['Tyranitar', 'Kyogre', 'Tyranitar'], [1], 'Moltres', 'first card, nothing to choose between them'],
])('after a faint, %o less %o against %s says why it sends in whom it does: %s', (party, fainted, opponent, why) => {
  expect(nextOut(DATA, cards(party), new Set(fainted), { species: opponent })?.why).toBe(why);
});

test.each<[(string | null)[], number, number[], string | null, number | undefined, string]>([
  [['Tyranitar', 'Kyogre', 'Giratina'], 0, [], 'Salamence', 1, 'Kyogre is safe, and Blizzard beats Salamence'],
  [['Tyranitar', 'Giratina', 'Kyogre'], 0, [], 'Salamence', 2, 'whichever card it is on'],
  [['Kyogre', 'Tyranitar', 'Kyogre'], 1, [], 'Salamence', 0, 'the first of two equals, the one out passed over'],
  [['Tyranitar', 'Kyogre', 'Giratina'], 0, [1], 'Salamence', undefined, 'the counter fainted'],
  [['Tyranitar', 'Giratina', null], 0, [], 'Salamence', undefined, 'Outrage beats Giratina; an unread card is none'],
  [['Kyogre', 'Tyranitar', 'Giratina'], 0, [], 'Salamence', undefined, 'Kyogre is not threatened by Salamence'],
  [['Latias', 'Kyogre'], 0, [], 'Glaceon', undefined, 'Kyogre is safe from Glaceon, but nothing of its beats it'],
  [
    ['Latias', 'Mamoswine'],
    0,
    [],
    'Sneasel',
    undefined,
    'Stone Edge beats a Sneasel, but Close Combat beats Mamoswine',
  ],
  [['Tyranitar', 'Kyogre'], 0, [], null, undefined, 'theirs not read'],
  [[null, 'Kyogre'], 0, [], 'Salamence', undefined, 'ours not read'],
])('with %o, slot %s out, less %o, against %s switches to slot %s: %s', (party, out, fainted, opponent, slot) => {
  expect(
    counterOf(DATA, cards(party), out, { species: party[out] ?? null }, new Set(fainted), { species: opponent })?.slot,
  ).toBe(slot);
});

/**
 * A Mega Mewtwo Y may hold Thunderbolt against Kyogre and Flamethrower against a Zacian, so neither is safe from it,
 * and Kyogre hits it harder. Which of the two it has thrown decides instead, until both of its own have been seen,
 * which with its mega move, Future Sight+, are all it has.
 */
test.each<[(string | null)[], string[], number, string]>([
  [['Kyogre', 'Zacian'], [], 0, "none safe from Mega Mewtwo Y's moves; hits hardest (Hydro Pump)"],
  [
    ['Kyogre', 'Zacian'],
    ['Thunderbolt'],
    1,
    "none safe from Mega Mewtwo Y's moves; the only one safe from the Thunderbolt it has thrown",
  ],
  [['Kyogre', 'Zacian'], ['Psystrike'], 0, "none safe from Mega Mewtwo Y's moves; hits hardest (Hydro Pump)"],
  [
    ['Zacian', 'Kyogre'],
    ['Thunderbolt', 'Flamethrower'],
    1,
    "none safe from Mega Mewtwo Y's moves; hits hardest (Hydro Pump)",
  ],
  [['Kyogre', 'Zacian'], ['Thunderbolt', 'Psystrike'], 1, "the only one safe from Mega Mewtwo Y's moves"],
  [
    ['Kyogre', 'Zacian'],
    ['Thunderbolt', 'Future Sight+'],
    1,
    "none safe from Mega Mewtwo Y's moves; the only one safe from the Thunderbolt it has thrown",
  ],
  [
    [null, 'Zacian'],
    ['Thunderbolt'],
    1,
    "none safe from Mega Mewtwo Y's moves; the only one safe from the Thunderbolt it has thrown",
  ],
  [[null, 'Kyogre'], ['Thunderbolt'], 1, "none safe from Mega Mewtwo Y's moves; hits hardest (Hydro Pump)"],
])('after a faint, of %o against a Mega Mewtwo Y seen to throw %o, sends in slot %s: %s', (party, seen, slot, why) => {
  const mewtwo = { species: 'Mega Mewtwo Y' };

  expect(nextOut(DATA, cards(party), new Set(), mewtwo, null, undefined, new Set(seen))).toEqual({ slot, why });
});

/**
 * Water Pulse, all that Glaceon's players run in this meta, is super effective against neither, and Dragonite hits
 * Glaceon harder. Avalanche, once seen, is super effective against Dragonite.
 */
test('a move seen makes a card unsafe though the opponent’s players do not run it', () => {
  const pulse = metaOf('Glaceon', ['Water Pulse']);
  const next = (seen: string[]) =>
    nextOut(DATA, cards(['Dragonite', 'Kyogre']), new Set(), { species: 'Glaceon' }, pulse, undefined, new Set(seen));

  expect(next([])).toEqual({ slot: 0, why: "safe from Glaceon's moves, and hits hardest (Draco Meteor)" });
  expect(next(['Avalanche'])).toEqual({ slot: 1, why: "the only one safe from Glaceon's moves" });
});

/**
 * Kyogre counters Salamence by Blizzard, which its species can hold. Its card's panel read Surf and Thunder, neither
 * super effective against a Dragon, and Giratina, the other benched, is hit by Outrage: nobody counters it.
 */
test('judges a benched card by the charged moves its panel was read with', () => {
  const read = cards(['Tyranitar', 'Kyogre', 'Giratina']).map((card) =>
    card.species === 'Kyogre' ? { ...card, moves: { fast: 'Waterfall', charged: ['Surf', 'Thunder'] } } : card,
  );

  expect(
    counterOf(DATA, cards(['Tyranitar', 'Kyogre', 'Giratina']), 0, { species: 'Tyranitar' }, new Set(), {
      species: 'Salamence',
    })?.slot,
  ).toBe(1);
  expect(counterOf(DATA, read, 0, { species: 'Tyranitar' }, new Set(), { species: 'Salamence' })).toBe(undefined);
});

// Stone Edge under the buttons: Mamoswine's species holds it, but its card's panel read Avalanche and High Horsepower.
test('tells which slot is out by the charged moves its card was read with', () => {
  const mamoswine = {
    species: 'Mamoswine',
    cp: 2500,
    moves: { fast: 'Powder Snow', charged: ['Avalanche', 'High Horsepower'] },
  };

  expect(activeOf(DATA, cards(['Latias', 'Mamoswine']), new Set(), ['Stone Edge'])).toBe(1);
  expect(activeOf(DATA, [{ species: 'Latias', cp: null }, mamoswine], new Set(), ['Stone Edge'])).toBe(undefined);
  expect(
    activeOf(DATA, [{ species: null, cp: null, moves: mamoswine.moves }], new Set(), ['Avalanche']),
    'a nickname read by its moves',
  ).toBe(0);
});

/**
 * One charged move read of a card not known to have its second locked is no surer than the species, OCR having missed
 * the other's row: Kyogre read with Surf alone may hold Blizzard and counters Salamence by it, and Mamoswine read with
 * Avalanche alone may hold Stone Edge.
 */
test('judges a card read with one charged move by every one its species can hold', () => {
  const one = (species: string, charged: string[]) => ({ species, cp: null, moves: { fast: null, charged } });
  const kyogre = [...cards(['Tyranitar']), one('Kyogre', ['Surf']), ...cards(['Giratina'])];

  expect(counterOf(DATA, kyogre, 0, { species: 'Tyranitar' }, new Set(), { species: 'Salamence' })?.slot).toBe(1);
  expect(activeOf(DATA, [...cards(['Latias']), one('Mamoswine', ['Avalanche'])], new Set(), ['Stone Edge'])).toBe(1);

  // A Mega's mega move is neither of its two charged moves, so Mega Mewtwo Y read with Psystrike and Future Sight+ may
  // hold Focus Blast.
  expect(activeOf(DATA, [one('Mega Mewtwo Y', ['Psystrike', 'Future Sight+'])], new Set(), ['Focus Blast'])).toBe(0);

  // With no species to add the rest it can hold, a nickname read with one move cannot be checked, and stands.
  const nickname = { species: null, cp: null, moves: { fast: null, charged: ['Avalanche'] } };

  expect(activeOf(DATA, [nickname, ...cards(['Mamoswine'])], new Set(), ['Stone Edge'])).toBe(0);
});

/**
 * A Mega's panel lists its mega move on a row of its own, which OCR can lose alone. The two charged moves read leave no
 * doubt over the third, which every one of the species holds.
 */
test('knows a Mega’s mega move where its card’s row for it went unread', () => {
  const card = (species: string | null, charged: string[]) => ({ species, cp: null, moves: { fast: null, charged } });
  const mewtwo = card('Mega Mewtwo Y', ['Focus Blast', 'Psystrike']);
  const seen = ['Psystrike', 'Future Sight+'];

  expect(activeOf(DATA, [mewtwo, card('Kyogre', ['Surf', 'Thunder'])], new Set(), seen)).toBe(0);
  expect(activeOf(DATA, [mewtwo, card(null, ['Surf'])], new Set(), seen), 'over a card that cannot be checked').toBe(0);
  expect(activeOf(DATA, [mewtwo], new Set(), ['Shadow Ball']), 'its other two are still the two read').toBe(undefined);
});

/**
 * One charged move read and the second locked is all the card has: the Zamazenta, Kyogre and Dragonite of a recorded
 * GBL set, whose Dragonite holds Outrage alone where its species can hold Hurricane and Draco Meteor, each a harder hit
 * on one of the two opponents it was sent in against.
 */
test('judges a card whose second charged move is locked by the one it has', () => {
  const card = (species: string | null, charged: string[], locked?: true) => ({
    species,
    cp: null,
    moves: { fast: null, charged, ...(locked && { locked }) },
  });
  const party = (locked?: true) => [
    card('Zamazenta', ['Close Combat'], locked),
    card('Kyogre', ['Hydro Pump', 'Avalanche']),
    card('Dragonite', ['Outrage'], locked),
  ];
  const against = (species: string, locked?: true) => nextOut(DATA, party(locked), new Set([0]), { species });

  expect(against('Passimian')?.why).toBe("safe from Passimian's moves, and hits hardest (Hurricane)");
  expect(against('Passimian', true)).toEqual({
    slot: 1,
    why: "safe from Passimian's moves, and hits hardest (Hydro Pump)",
  });
  expect(against('Goodra')?.why).toBe("none safe from Goodra's moves; hits hardest (Draco Meteor)");
  expect(against('Goodra', true)).toEqual({ slot: 2, why: "none safe from Goodra's moves; hits hardest (Outrage)" });

  // Kyogre with Surf alone has no Blizzard to counter Salamence by, and Mamoswine with Avalanche alone is not the one
  // out with Stone Edge under its button.
  const kyogre = [...cards(['Tyranitar']), card('Kyogre', ['Surf'], true)];

  expect(counterOf(DATA, kyogre, 0, { species: 'Tyranitar' }, new Set(), { species: 'Salamence' })).toBe(undefined);
  expect(activeOf(DATA, [card('Mamoswine', ['Avalanche'], true)], new Set(), ['Stone Edge'])).toBe(undefined);

  // A nickname read so can be checked by its one move, with no species to go on.
  expect(activeOf(DATA, [card(null, ['Avalanche'], true)], new Set(), ['Stone Edge'])).toBe(undefined);
  expect(activeOf(DATA, [card(null, ['Avalanche'], true)], new Set(), ['Avalanche'])).toBe(0);
});

test('a counter says why it was switched to', () => {
  expect(
    counterOf(DATA, cards(['Tyranitar', 'Kyogre']), 0, { species: 'Tyranitar' }, new Set(), { species: 'Salamence' })
      ?.why,
  ).toBe("Tyranitar is hit super effectively; Blizzard is, and nothing of Salamence's is");
});

/**
 * A Giratina whose Dragon Pulse was banked on the bench finishes Salamence as it lands, which comes before Kyogre being
 * the one safe from Salamence's moves: the opponent gone, nothing of its lands on Giratina.
 */
test('after a faint, sends in the one whose banked energy finishes the opponent, ahead of the one safe from it', () => {
  const party = ['Tyranitar', 'Giratina', 'Kyogre'];
  const banked = new Map([[1, 'Dragon Pulse']]);
  const seen = new Set(['Outrage']);

  expect(nextOut(DATA, cards(party), new Set([0]), { species: 'Salamence' }, null, banked)).toEqual({
    slot: 1,
    why: 'its banked Dragon Pulse finishes Salamence',
  });
  expect(
    nextOut(DATA, cards(party), new Set([0]), { species: 'Salamence' }, null, banked, seen)?.slot,
    'though seen to throw Outrage, which hits Giratina super effectively',
  ).toBe(1);
  expect(nextOut(DATA, cards(party), new Set([0, 1]), { species: 'Salamence' }, null, banked)?.slot, 'it fainted').toBe(
    2,
  );
});

/** Kyogre alone is safe from Salamence's moves, and Giratina is who a shield was kept for. */
test('after a faint, sends in the one a shield was kept for, ahead of the one safe from the opponent', () => {
  const next = (keptFor: number[], banked?: Map<number, string>) =>
    nextOut(
      DATA,
      cards(['Tyranitar', 'Giratina', 'Kyogre']),
      new Set([0]),
      { species: 'Salamence' },
      null,
      banked,
      undefined,
      keptFor,
    );

  const safe = { slot: 2, why: "the only one safe from Salamence's moves" };

  expect(next([1])).toEqual({ slot: 1, why: 'beats Salamence with the shield kept for the bench' });
  expect(next([1, 2]), 'kept for both').toEqual(safe);
  expect(next([0]), 'kept for the one that fainted').toEqual(safe);
  expect(next([1], new Map([[2, 'Blizzard']])), 'another finishes it from the bench').toEqual({
    slot: 2,
    why: 'its banked Blizzard finishes Salamence',
  });
});

test.each<[(string | null)[], number, number[], string | null, number | undefined, string]>([
  [['Latias', 'Kyogre'], 0, [], 'Glaceon', 1, 'Kyogre is safe from Glaceon, though nothing of its beats it'],
  [['Tyranitar', 'Giratina', 'Kyogre'], 0, [], 'Salamence', 2, 'Giratina is hit by Outrage; Kyogre is not'],
  [['Tyranitar', 'Kyogre', 'Kyogre'], 0, [1], 'Salamence', 2, 'the one safe fainted, the other taken'],
  [['Latias', 'Mamoswine'], 0, [], 'Sneasel', undefined, 'Close Combat hits Mamoswine'],
  [['Kyogre', 'Tyranitar'], 0, [], 'Salamence', undefined, 'Kyogre is not threatened by Salamence'],
  [['Latias', 'Kyogre'], 0, [], null, undefined, 'theirs not read'],
  [[null, 'Kyogre'], 0, [], 'Glaceon', undefined, 'ours not read'],
  [['Latias', null], 0, [], 'Glaceon', undefined, 'an unread card is not known safe'],
])(
  'with %o, slot %s out, less %o, against %s banks by switching to slot %s: %s',
  (party, out, fainted, opponent, slot) => {
    expect(
      refugeOf(DATA, cards(party), out, { species: party[out] ?? null }, new Set(fainted), { species: opponent })?.slot,
    ).toBe(slot);
  },
);

test.each<[(string | null)[], { attack: number; defense: number }, string | null, number | undefined, string]>([
  [['Latias', 'Kyogre'], { attack: -2, defense: 0 }, 'Glaceon', 1, 'Kyogre is safe from Glaceon'],
  [['Kyogre', 'Kyogre'], { attack: 0, defense: -1 }, 'Salamence', 1, 'ours need not be threatened'],
  [['Latias', 'Mamoswine'], { attack: -1, defense: 0 }, 'Sneasel', undefined, 'Close Combat hits Mamoswine'],
  [['Latias', 'Kyogre'], { attack: 0, defense: 0 }, 'Glaceon', undefined, 'nothing dropped'],
  [['Latias', 'Kyogre'], { attack: 1, defense: 1 }, 'Glaceon', undefined, 'a rise is kept'],
  [['Latias', 'Kyogre'], { attack: -2, defense: 0 }, null, undefined, 'theirs not read'],
  [[null, 'Kyogre'], { attack: -2, defense: 0 }, 'Glaceon', undefined, 'ours not read'],
  [['Latias', null], { attack: -2, defense: 0 }, 'Glaceon', undefined, 'an unread card is not known safe'],
])('with %o and stages %o against %s clears the drop by switching to slot %s: %s', (party, stages, opponent, slot) => {
  expect(
    clearerOf(DATA, cards(party), 0, { species: party[0] ?? null }, stages, new Set(), { species: opponent })?.slot,
  ).toBe(slot);
});

test('a switch clearing a drop says what it clears', () => {
  expect(
    clearerOf(DATA, cards(['Latias', 'Kyogre']), 0, { species: 'Latias' }, { attack: -1, defense: -2 }, new Set(), {
      species: 'Glaceon',
    })?.why,
  ).toBe("clearing −1 attack and −2 defense; Kyogre is safe from Glaceon's moves");
});

test('a refuge says why it was switched to', () => {
  expect(
    refugeOf(DATA, cards(['Latias', 'Kyogre']), 0, { species: 'Latias' }, new Set(), { species: 'Glaceon' })?.why,
  ).toBe("Latias is hit super effectively and banks its energy; Kyogre is safe from Glaceon's moves");
});

test.each<[number[], [number, string[]][], string | null, number | undefined, string]>([
  [[], [[1, ['Dragon Pulse']]], 'Salamence', 1, 'the one with energy banked'],
  [
    [],
    [
      [1, ['Dragon Pulse']],
      [2, ['Surf']],
    ],
    'Salamence',
    2,
    'Kyogre safe from Salamence, Giratina not',
  ],
  [[], [[0, ['Stone Edge']]], 'Salamence', undefined, 'only the one out has any banked'],
  [[1], [[1, ['Dragon Pulse']]], 'Salamence', undefined, 'the one with energy banked fainted'],
  [[], [[1, []]], 'Salamence', undefined, 'nothing lit as it left'],
  [[], [[1, ['Dragon Pulse']]], null, undefined, 'theirs not read'],
])('less %o, with %o banked, against %s draws the shield with slot %s: %s', (fainted, banked, opponent, slot) => {
  expect(
    stripperOf(DATA, cards(['Tyranitar', 'Giratina', 'Kyogre']), 0, new Set(fainted), new Map(banked), {
      species: opponent,
    })?.slot,
  ).toBe(slot);
});

test('a shield drawer says why it was switched to', () => {
  const banked = new Map([[1, ['Surf', 'Blizzard']]]);

  expect(stripperOf(DATA, cards(['Tyranitar', 'Kyogre']), 0, new Set(), banked, { species: 'Salamence' })?.why).toBe(
    "Kyogre has Surf and Blizzard banked to draw Salamence's shield",
  );
});

/** A meta in which Charizard is run with Blast Burn and Dragon Claw. */
const CHARIZARD_RUN = metaOf('Charizard', ['Blast Burn', 'Dragon Claw']);

/**
 * Our lead Venusaur against Charizard, whose Blast Burn hits it super effectively: switched, ahead of the throw, to a
 * benched card resisting Blast Burn that Dragon Claw does not hit super effectively either. The banner's two moves
 * stand for PvPoke's, and in Training, PvPoke's meta not loaded, only a move the banner named is feared.
 */
test.each<[(string | null)[], number[], string | null, string[], number | undefined, string, Meta | null]>([
  [['Venusaur', 'Azumarill'], [], 'Charizard', [], 1, 'Azumarill resists Blast Burn', CHARIZARD_RUN],
  [['Venusaur', 'Dragonite'], [], 'Charizard', [], undefined, 'Dragon Claw hits Dragonite', CHARIZARD_RUN],
  [['Venusaur', 'Mewtwo'], [], 'Charizard', [], undefined, 'Mewtwo takes Blast Burn neutral', CHARIZARD_RUN],
  [
    ['Venusaur', 'Dragonite'],
    [],
    'Charizard',
    ['Blast Burn', 'Overheat'],
    1,
    'the banner named two moves, neither of them Dragon Claw',
    CHARIZARD_RUN,
  ],
  [['Venusaur', 'Azumarill', 'Tyranitar'], [], 'Charizard', [], 2, 'Stone Edge hits hardest', CHARIZARD_RUN],
  [['Venusaur', 'Azumarill', 'Azumarill'], [], 'Charizard', [], 1, 'the first of equals', CHARIZARD_RUN],
  [['Venusaur', 'Azumarill'], [1], 'Charizard', [], undefined, 'the resister fainted', CHARIZARD_RUN],
  [['Azumarill', 'Venusaur'], [], 'Charizard', [], undefined, 'Azumarill is not hit super effectively', CHARIZARD_RUN],
  [['Venusaur', 'Azumarill'], [], 'Charizard', [], undefined, 'nothing feared in Training before a banner', null],
  [['Venusaur', 'Azumarill'], [], 'Charizard', ['Blast Burn'], 1, 'the banner named Blast Burn', null],
  [[null, 'Azumarill'], [], 'Charizard', [], undefined, 'ours not read', CHARIZARD_RUN],
  [['Venusaur', 'Azumarill'], [], null, [], undefined, 'theirs not read', CHARIZARD_RUN],
  [['Venusaur', null], [], 'Charizard', [], undefined, 'an unread card is not known to resist', CHARIZARD_RUN],
  [['Venusaur', 'Missingno'], [], 'Charizard', [], undefined, 'nor is a card naming no form', CHARIZARD_RUN],
])(
  'our lead %o, less %o, against %s with %o named, switches ahead of the throw to slot %s: %s',
  (party, fainted, opponent, seen, slot, _, meta) => {
    expect(
      resisterOf(
        DATA,
        cards(party),
        0,
        { species: party[0] ?? null },
        new Set(fainted),
        { species: opponent },
        new Set(seen),
        meta,
      )?.slot,
    ).toBe(slot);
  },
);

/**
 * The move a resister is switched to ahead of, and its cost, which the caller times the switch by: of two feared, the
 * cheaper. Articuno is hit super effectively by Moltres's Overheat and Ancient Power both, and Swampert resists both.
 */
test('a resister says which move it is switched to ahead of, and why', () => {
  const lead = (species: string) => ({ species });

  expect(
    resisterOf(
      DATA,
      cards(['Venusaur', 'Azumarill']),
      0,
      lead('Venusaur'),
      new Set(),
      lead('Charizard'),
      new Set(),
      CHARIZARD_RUN,
    ),
  ).toEqual({
    slot: 1,
    move: 'Blast Burn',
    cost: 50,
    why: "Azumarill resists it, and nothing of Charizard's is super effective",
  });
  expect(
    resisterOf(
      DATA,
      cards(['Articuno', 'Swampert']),
      0,
      lead('Articuno'),
      new Set(),
      lead('Moltres'),
      new Set(),
      metaOf('Moltres', ['Overheat', 'Ancient Power']),
    ),
  ).toEqual({
    slot: 1,
    move: 'Ancient Power',
    cost: 45,
    why: "Swampert resists it and Overheat, and nothing of Moltres's is super effective",
  });
});

test('no button is best while one of a pair has no move read under it', () => {
  expect(bestButton(DATA, new Map([[0.69, 'Avalanche']]), [], [])?.x).toBe(undefined);
  expect(bestButton(DATA, new Map(), [], [])?.x).toBe(undefined);
  expect(bestButton(DATA, new Map([[0.499, 'Shadow Sneak']]), [], [])?.x).toBe(0.499);
});

test('of the lit buttons, the one worth the most is thrown now', () => {
  const kyogre = formsOf(DATA, { species: 'Kyogre' });
  const entei = typesOf(DATA, { species: 'Entei' });
  const fire = new Map([
    [0.31, 'Overheat'],
    [0.69, 'Flamethrower'],
  ]);
  const fly = new Map([
    [0.31, 'Fly'],
    [0.69, 'Brave Bird'],
  ]);

  expect(bestLit(DATA, KYOGRE, [0.69], kyogre, entei), 'Avalanche, the only one lit').toBe(0.69);
  expect(bestLit(DATA, KYOGRE, [0.31, 0.69], kyogre, entei), 'Hydro Pump, both lit').toBe(0.31);
  expect(bestLit(DATA, KYOGRE, [], kyogre, entei), 'none lit').toBe(undefined);
  expect(bestLit(DATA, new Map([[0.31, 'Hydro Pump']]), [0.69], kyogre, entei), 'no move read under it').toBe(
    undefined,
  );
  expect(bestLit(DATA, fire, [0.31, 0.69], [], []), 'Flamethrower over an Overheat that leaves ours −2').toBe(0.69);
  expect(bestLit(DATA, fire, [0.31, 0.69], [], [], { lastHit: true }), 'Overheat, on our last hit').toBe(0.31);
  expect(
    bestLit(DATA, fly, [0.31, 0.69], formsOf(DATA, { species: 'Moltres', types: ['Dark', 'Flying'] }), []),
    'Brave Bird, 156 to Fly’s 96, a throw that may be our last being worth what it hits for',
  ).toBe(0.69);
  expect(bestLit(DATA, GLACEON, [0.31, 0.69], formsOf(DATA, { species: 'Glaceon' }), []), 'Avalanche, 45 to 55').toBe(
    0.69,
  );
});

/**
 * Snorlax with Earthquake on the left and Body Slam on the right, holding for Body Slam into a Garchomp and for
 * Earthquake into an Ampharos, as `bestButton` does per energy; Glaceon holding for Avalanche over an Ice Beam as
 * strong; and Kyogre baiting Entei with Avalanche.
 */
test('before a feared faint, the lit move worth the most goes, passing over the move chosen where it is lit', () => {
  const fear = 'Psyshock would faint us, 40 energy affords it';
  const snorlax = new Map([
    [0.31, 'Earthquake'],
    [0.69, 'Body Slam'],
  ]);
  const own = formsOf(DATA, { species: 'Snorlax' });
  const garchomp = typesOf(DATA, { species: 'Garchomp' });
  const ampharos = typesOf(DATA, { species: 'Ampharos' });
  const slam = { x: 0.69, bait: false };
  const quake = { x: 0.31, bait: false };

  expect(beforeFainting(DATA, snorlax, [0.31, 0.69], own, garchomp, slam, fear), 'Earthquake, 120 to 78').toEqual({
    x: 0.31,
    bait: false,
    why: `${fear}; worth more than Body Slam`,
  });
  expect(beforeFainting(DATA, snorlax, [0.69], own, ampharos, quake, fear), 'Body Slam, the one lit').toEqual({
    x: 0.69,
    bait: false,
    why: `${fear}; not holding for Earthquake`,
  });
  expect(beforeFainting(DATA, snorlax, [0.31, 0.69], own, ampharos, quake, fear), 'the move chosen').toBe(undefined);
  expect(beforeFainting(DATA, snorlax, [], own, garchomp, slam, fear), 'nothing lit').toBe(undefined);
  expect(
    beforeFainting(
      DATA,
      GLACEON,
      [0.31, 0.69],
      formsOf(DATA, { species: 'Glaceon' }),
      [],
      { x: 0.69, bait: false },
      fear,
    ),
    'Avalanche, as good as Ice Beam for 10 less',
  ).toBe(undefined);
  expect(
    beforeFainting(
      DATA,
      KYOGRE,
      [0.31, 0.69],
      formsOf(DATA, { species: 'Kyogre' }),
      typesOf(DATA, { species: 'Entei' }),
      { x: 0.69, bait: true },
      fear,
    )?.why,
    'Hydro Pump over the bait',
  ).toBe(`${fear}; worth more than Avalanche`);
});

test('an opponent’s form is allowed for what its players run, of what it can hold', () => {
  const [alolan, kantonian] = ['Alola', null].map((form) =>
    DATA.forms.find((f) => f.species === 'Marowak' && f.form === form && !f.costume),
  );
  const ranked = ['Bone Club', 'Rock Slide', 'Earthquake', 'Shadow Bone', 'Flame Wheel', 'Shadow Ball', 'Return'];
  const marowak = metaOf('Marowak', ranked).movesets.get('Marowak');

  expect(kantonian && chargedOf(kantonian, marowak), 'Return, which players run').toStrictEqual([
    'Bone Club',
    'Earthquake',
    'Rock Slide',
    'Return',
  ]);
  expect(alolan && chargedOf(alolan, marowak)).toStrictEqual([
    'Bone Club',
    'Shadow Ball',
    'Flame Wheel',
    'Shadow Bone',
    'Return',
  ]);
  expect(kantonian && chargedOf(kantonian), 'without a meta, every move bar Frustration and Return').toStrictEqual([
    'Bone Club',
    'Dig',
    'Earthquake',
    'Rock Slide',
  ]);
  expect(
    kantonian && chargedOf(kantonian, metaOf('Marowak', ['Hydro Pump']).movesets.get('Marowak')),
    'nothing it can hold ranked, so as if unranked',
  ).toStrictEqual(['Bone Club', 'Dig', 'Earthquake', 'Rock Slide']);
  expect(kantonian && chargedOf(kantonian, marowak, new Set(['Dig'])), 'one seen, beside what they run').toStrictEqual([
    'Dig',
    'Bone Club',
    'Earthquake',
    'Rock Slide',
    'Return',
  ]);
  expect(
    kantonian && chargedOf(kantonian, marowak, new Set(['Dig', 'Bone Club'])),
    'two seen, all it has',
  ).toStrictEqual(['Dig', 'Bone Club']);
});

test('an opponent’s form is told by the charged moves it is named using', () => {
  const able = (...named: string[]) =>
    formsWith(formsOf(DATA, { species: 'Kyurem' }), new Set(named)).map((form) => form.form);

  expect(able()).toStrictEqual(['Black', null, 'White']);
  expect(able('Blizzard'), 'which every form can hold').toStrictEqual(['Black', null, 'White']);
  expect(able('Blizzard', 'Fusion Flare')).toStrictEqual(['White']);
  expect(able('Fusion Flare', 'Fusion Bolt'), 'one of them misread, no form having both').toStrictEqual([
    'Black',
    null,
    'White',
  ]);
});

/** Black Kyurem's Fusion Bolt is super effective against Kyogre, and nothing of White Kyurem's is. */
test('the moves of a form the opponent cannot be are not allowed for', () => {
  const kyogre = { species: 'Kyogre' };
  const kyurem = { species: 'Kyurem', types: ['Dragon', 'Ice'] };
  const meta = metaOf('Kyurem', ['Fusion Bolt', 'Fusion Flare', 'Ice Burn']);
  const flare = new Set(['Fusion Flare']);
  const bolt = metaOf('Kyurem', ['Fusion Bolt']);
  const resister = (seen?: ReadonlySet<string>) =>
    resisterOf(DATA, cards(['Kyogre', 'Zekrom']), 0, kyogre, new Set(), kyurem, seen, bolt)?.move;

  expect(threatened(DATA, kyogre, kyurem, meta)).toBe(true);
  expect(threatened(DATA, kyogre, kyurem, meta, flare)).toBe(false);
  expect(resister()).toBe('Fusion Bolt');
  expect(resister(flare)).toBe(undefined);
  expect(likeliest(DATA, kyurem, meta, flare)).toStrictEqual(['Fusion Flare', 'Ice Burn']);
});

test('a fight is worked out against the moves an opponent most likely holds', () => {
  const marowak = { species: 'Marowak', types: ['Ground'] as const };
  const meta = metaOf('Marowak', ['Bone Club', 'Shadow Bone', 'Rock Slide', 'Earthquake']);

  expect(likeliest(DATA, marowak, meta), 'the two most used that its form can hold').toEqual([
    'Bone Club',
    'Rock Slide',
  ]);
  expect(likeliest(DATA, marowak, meta, new Set(['Dig'])), 'one seen ahead of them').toEqual(['Dig', 'Bone Club']);
  expect(likeliest(DATA, marowak, meta, new Set(['Dig', 'Earthquake'])), 'two seen').toEqual(['Dig', 'Earthquake']);
  expect(likeliest(DATA, marowak, null, new Set(['Dig'])), 'the other unknown, as in Training').toEqual([]);
  expect(
    likeliest(DATA, { species: 'Mega Mewtwo Y' }, metaOf('Mega Mewtwo Y', ['Psystrike', 'Shadow Ball'])),
    'a Mega’s mega move, which it always holds, beside its two',
  ).toEqual(['Psystrike', 'Shadow Ball', 'Future Sight+']);
});

test('a threat and who goes in allow for only what the opponent’s players run', () => {
  const pulse = metaOf('Glaceon', ['Water Pulse']);
  const party = ['Latias', 'Mamoswine', 'Giratina'];

  expect(threatened(DATA, { species: 'Latias' }, { species: 'Glaceon' }, pulse), 'Water Pulse into Dragon').toBe(false);
  expect(threatened(DATA, { species: 'Latias' }, { species: 'Glaceon' }, metaOf('Glaceon', ['Avalanche']))).toBe(true);
  expect(
    threatened(DATA, { species: 'Latias' }, { species: 'Glaceon' }, metaOf('Entei', [])),
    'a meta without Glaceon',
  ).toBe(true);
  expect(
    nextOut(DATA, cards(party), new Set([0]), { species: 'Glaceon' }, pulse)?.slot,
    'Giratina takes Water Pulse; Mamoswine does not',
  ).toBe(2);
});

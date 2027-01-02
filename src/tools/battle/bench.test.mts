/**
 * Our switches as a battle plays them out, against the tests' game master: decided on, tapped, judged by the HUD after
 * the tap, held back by the switch timer or dropped, and the energy each leaves banked on the bench, on the pairings
 * the strategy's own tests pin. Tyranitar is threatened by Salamence, which Kyogre counters and is safe from.
 */

import { expect, test } from 'vitest';
import { Bench, type Field } from './bench.mts';
import { NO_STAGE_PAIR, NO_STAGES } from './damage.mts';
import { place } from '../../core/layout.mts';
import type { Meta } from './meta.mts';
import { BENCH, BENCH_ANCHOR } from './play.mts';
import { nextOut, type Typing } from './strategy.mts';
import { DATA } from '../../testing/game-master.mts';
import { cards, metaOf } from './test-helpers.mts';

/** A stream frame's size, which the bench's cards are placed on. */
const SCREEN = { width: 360, height: 760 };

/**
 * A frame of the fight against a Salamence of CP 2480, both sides whole with both shields, `party`'s slot `slot` out at
 * CP 2400 and nothing lit, but as `over` has it.
 */
function fieldOf(party: readonly string[], slot: number, over: Partial<Field> = {}): Field {
  return {
    now: 0,
    party: cards(party),
    fainted: new Set(),
    facing: {
      own: { species: party[slot] ?? null, cp: 2400 },
      opponent: { species: 'Salamence', cp: 2480 },
      cap: 2500,
    },
    hp: { own: 1, opponent: 1 },
    shields: { ours: 2, theirs: 2 },
    stages: NO_STAGE_PAIR,
    fighting: true,
    anchored: false,
    screen: SCREEN,
    slot,
    cap: 2500,
    moves: new Map(),
    lit: [],
    best: undefined,
    finish: false,
    throwing: false,
    pending: false,
    lastHit: false,
    estimate: null,
    affordable: undefined,
    seen: undefined,
    ...over,
  };
}

/** A read of our HUD naming `own`, at `ownCp`, with `moves` under the buttons and `ownTypes` off the icons. */
const hud = (
  own: string | null,
  ownCp: number | null = null,
  moves = new Map<number, string>(),
  ownTypes: Typing | null = null,
) => ({ own, ownCp, ownTypes, moves });

/** A bench and what it tells, each event after the side it is of. */
function benchOf(meta: Meta | null = null): { bench: Bench; events: string[] } {
  const events: string[] = [];
  const bench = new Bench(DATA, meta, (line, side, why) =>
    events.push(`${side ?? 'run'}: ${line}${why ? `: ${why}` : ''}`),
  );

  return { bench, events };
}

const COUNTER = "Tyranitar is hit super effectively; Blizzard is, and nothing of Salamence's is";

test("answers the opponent's switch with a counter, tapped once the newcomer has flown in", () => {
  const { bench } = benchOf();

  bench.newcomer(1_000, true);
  bench.decide(fieldOf(['Tyranitar', 'Kyogre', 'Giratina'], 0, { now: 1_500 }));

  // The bench's cards are the slots not fainted bar the one out, so Kyogre's is the first.
  expect(bench.chosen).toEqual({
    slot: 1,
    why: COUNTER,
    at: place(BENCH[0] ?? [0, 0], BENCH_ANCHOR, SCREEN),
    strip: false,
    from: 0,
  });
  expect(bench.flying(1_500)).toBe(true);
  expect(bench.flying(3_000)).toBe(false);
});

test('leaves a newcomer sent in after a faint unanswered', () => {
  const { bench } = benchOf();
  const lit = { moves: new Map([[0.31, 'Stone Edge']]), lit: [0.31] };

  bench.newcomer(1_000, false);
  bench.decide(fieldOf(['Tyranitar', 'Kyogre', 'Giratina'], 0, { now: 3_000, ...lit }));

  expect(bench.chosen).toBe(undefined);
});

test.each([
  ['the newcomer flies in', 1_000],
  ['the tap waits for our swipes to stop', 2_100],
])('gives up a switch decided on, where a lit move comes to finish the newcomer while %s', (_, now) => {
  const { bench } = benchOf();
  const field = fieldOf(['Tyranitar', 'Kyogre', 'Giratina'], 0);

  bench.newcomer(0, true);
  bench.decide({ ...field, now: 500 });
  expect(bench.chosen?.slot).toBe(1);

  bench.decide({ ...field, now, finish: true });
  expect(bench.chosen).toBe(undefined);
});

/**
 * Who is out as `own` faces `opponent`, for the tests of what the opponent has been seen to throw: a Mega Mewtwo Y may
 * hold something super effective against any of ours here, Flamethrower against Zacian, but once seen to throw
 * Thunderbolt and Psystrike holds only those and Future Sight+, none of them against Zacian or Tyranitar.
 */
const against = (own: string, opponent: string): Pick<Field, 'facing'> => ({
  facing: { own: { species: own, cp: 2400 }, opponent: { species: opponent, cp: 2480 }, cap: 2500 },
});
const HELD = new Set(['Thunderbolt', 'Psystrike']);

test('counters the opponent’s switch with none that a move it has thrown hits super effectively', () => {
  const party = ['Entei', 'Latias'];

  // Glaceon's players run Water Pulse alone, which Latias resists; Avalanche is super effective against it.
  const chosen = (seen?: Set<string>) => {
    const { bench } = benchOf(metaOf('Glaceon', ['Water Pulse']));

    bench.newcomer(0, true);
    bench.decide(fieldOf(party, 0, { ...against('Entei', 'Glaceon'), now: 3_000, seen }));

    return bench.chosen?.slot;
  };

  expect(chosen()).toBe(1);
  expect(chosen(new Set(['Avalanche']))).toBe(undefined);
});

// Water Pulse is super effective against Entei, and Melmetal, which Glaceon can't hit so, counters it by Rock Slide.
test('stays in against an opponent whose two moves it has thrown do not hit ours super effectively', () => {
  const chosen = (seen?: Set<string>) => {
    const { bench } = benchOf();
    const lit = { moves: new Map([[0.31, 'Overheat']]), lit: [0.31] };

    bench.newcomer(0, true);
    bench.decide(fieldOf(['Entei', 'Melmetal'], 0, { ...against('Entei', 'Glaceon'), ...lit, now: 3_000, seen }));

    return bench.chosen?.slot;
  };

  expect(chosen()).toBe(1);
  expect(chosen(new Set(['Avalanche', 'Ice Beam']))).toBe(undefined);
});

test.each<[string, Partial<Field>, string]>([
  [
    'bank a lit move',
    { moves: new Map([[0.31, 'Surf']]), lit: [0.31] },
    "Kyogre is hit super effectively and banks its energy; Zacian is safe from Mega Mewtwo Y's moves",
  ],
  [
    'clear a drop',
    { stages: { own: { attack: -1, defense: 0 }, their: NO_STAGES } },
    "clearing −1 attack; Zacian is safe from Mega Mewtwo Y's moves",
  ],
])('switches to %s to one safe from the two moves the opponent has thrown', (_, over, why) => {
  const chosen = (seen?: Set<string>) => {
    const { bench } = benchOf();

    bench.newcomer(0, true);
    bench.decide(
      fieldOf(['Kyogre', 'Zacian'], 0, { ...against('Kyogre', 'Mega Mewtwo Y'), ...over, now: 3_000, seen }),
    );

    return bench.chosen;
  };

  expect(chosen()).toBe(undefined);
  expect(chosen(HELD)).toMatchObject({ slot: 1, why });
});

// Charizard's Blast Burn costs 50, named by its banner, and Azumarill resists it.
test('gives up a switch ahead of a charged move, where it is thrown before the tap', () => {
  const { bench } = benchOf();
  const field = fieldOf(['Venusaur', 'Azumarill', 'Giratina'], 0, {
    facing: { own: { species: 'Venusaur', cp: 2400 }, opponent: { species: 'Charizard', cp: 2480 }, cap: 2500 },
    anchored: true,
    seen: new Set(['Blast Burn']),
    estimate: { energy: 48, fast: 'Fire Spin', gain: 10 },
    affordable: 58,
  });

  bench.decide({ ...field, now: 3_000 });
  expect(bench.chosen?.slot).toBe(1);

  bench.decide({ ...field, now: 13_000, affordable: 8 });
  expect(bench.chosen).toBe(undefined);
});

// Stone Edge lit to throw, no shield of ours left and Tyranitar all but fainted: it is drawn into Salamence's shield.
test('stays in, doomed, rather than switch, and says so once', () => {
  const { bench, events } = benchOf();
  const field = fieldOf(['Tyranitar', 'Kyogre', 'Giratina'], 0, {
    hp: { own: 0.05, opponent: 1 },
    shields: { ours: 0, theirs: 1 },
    moves: new Map([[0.31, 'Stone Edge']]),
    lit: [0.31],
    best: 0.31,
  });

  bench.newcomer(0, true);
  bench.decide({ ...field, now: 3_000 });
  bench.decide({ ...field, now: 3_100 });

  expect(bench.chosen).toBe(undefined);
  expect(events).toEqual(['own: staying in against Salamence: Stone Edge drawn into a shield before Tyranitar faints']);
});

test('tries a dropped tap once more, then nothing more for `REFUSED_MS`', () => {
  const { bench, events } = benchOf();
  const party = ['Tyranitar', 'Kyogre', 'Giratina'];
  const field = fieldOf(party, 0, { moves: new Map([[0.31, 'Stone Edge']]), lit: [0.31] });
  const tyranitar = hud('Tyranitar');

  // No label read yet, Stone Edge being what its card says is under the button.
  const read = new Map<number, string>();

  bench.newcomer(0, true);
  bench.decide({ ...field, now: 3_000 });
  bench.tapped({ ...field, now: 3_000 }, read);

  expect(bench.switching).toBe(true);
  expect(bench.judge(tyranitar, 4_000, field.party, 4_000), 'read too soon').toEqual({ kind: 'early', due: 4_500 });
  expect(bench.judge(tyranitar, 4_600, field.party, 4_600), 'read too soon').toEqual({ kind: 'early', due: 5_000 });
  expect(bench.judge(tyranitar, 5_000, field.party, 5_500)).toEqual({
    kind: 'refused',
    from: 0,
    stages: NO_STAGES,
    moves: read,
  });

  // Answered afresh, as though never tapped.
  bench.decide({ ...field, now: 6_000 });
  expect(bench.chosen?.slot).toBe(1);

  bench.tapped({ ...field, now: 6_000 }, field.moves);
  expect(bench.judge(tyranitar, 8_000, field.party, 8_000)?.kind).toBe('refused');

  // Not answered a third time, nor Stone Edge banked by a refuge, until 10s on.
  bench.decide({ ...field, now: 17_999 });
  expect(bench.chosen).toBe(undefined);

  bench.decide({ ...field, now: 18_000 });
  expect(bench.chosen?.why).toBe(
    "Tyranitar is hit super effectively and banks its energy; Kyogre is safe from Salamence's moves",
  );

  const switching = `own: switching to Kyogre against Salamence, banking Stone Edge: ${COUNTER}`;
  const dropped = 'own: Kyogre not sent in: taken as dropped, no switch of ours in the last 45s';

  expect(events).toEqual([switching, dropped, switching, dropped]);
});

// Kyogre went in at 3s, fainted, and Tyranitar was sent back in against Salamence switched in again, which the second
// Kyogre counters: tapped as Salamence lands, `FLY_IN_MS` after it is first read at `at`.
test.each([
  ['7s after Kyogre went in', 10_000, undefined],
  ['a millisecond short of it', 45_999, undefined],
  ['as it runs out', 46_000, 2],
])("counters the opponent's switch only once our switch timer has run: %s", (_, at, slot) => {
  const { bench } = benchOf();
  const field = fieldOf(['Tyranitar', 'Kyogre', 'Kyogre'], 0);

  bench.newcomer(0, true);
  bench.decide({ ...field, now: 3_000 });
  bench.tapped({ ...field, now: 3_000 }, field.moves);
  expect(bench.judge(hud('Kyogre'), 5_000, field.party, 5_000)).toEqual({ kind: 'took' });

  bench.sentIn(0);
  bench.newcomer(at, true);
  bench.decide({ ...field, fainted: new Set([1]), now: at });

  expect(bench.chosen?.slot).toBe(slot);
});

test('has either of the two a switch under way is between as the one that may be out', () => {
  const { bench } = benchOf();
  const field = fieldOf(['Tyranitar', 'Kyogre', 'Giratina'], 0, {
    party: [
      { species: 'Tyranitar', cp: 2410 },
      { species: 'Kyogre', cp: 2490 },
      { species: 'Giratina', cp: null },
    ],
    stages: { own: { attack: 0, defense: -2 }, their: NO_STAGES },
  });

  bench.newcomer(0, true);
  bench.decide({ ...field, now: 3_000 });
  expect(bench.between).toBe(undefined);

  bench.tapped({ ...field, now: 3_000 }, field.moves);
  expect(bench.between).toEqual([
    { own: { species: 'Tyranitar', cp: 2400 }, stages: { attack: 0, defense: -2 } },
    { own: { species: 'Kyogre', cp: 2490 }, stages: NO_STAGES },
  ]);

  // Named within the 2s it takes to tell that a switch was not taken.
  expect(bench.judge(hud('Kyogre'), 3_600, field.party, 3_600)).toEqual({ kind: 'took' });
  expect(bench.between).toBe(undefined);
});

// A move label misread as one none of ours holds, as `TIVE` read as Dive, leaves ours out unread as the card is tapped.
test('records a tap made while ours out is unread against the slot the switch was decided from', () => {
  const { bench, events } = benchOf();
  const field = fieldOf(['Tyranitar', 'Kyogre', 'Giratina'], 0);

  bench.newcomer(0, true);
  bench.decide({ ...field, now: 3_000 });
  expect(bench.chosen).toMatchObject({ slot: 1, from: 0 });

  bench.tapped({ ...field, slot: undefined, now: 3_000 }, field.moves);

  expect(bench.chosen).toBe(undefined);
  expect(bench.switching).toBe(true);
  expect(bench.judge(hud('Tyranitar'), 5_000, field.party, 5_000)).toMatchObject({
    kind: 'refused',
    from: 0,
  });
  expect(events[0]).toMatch(/^own: switching to Kyogre against Salamence/);
});

/**
 * Tyranitar, nicknamed so the HUD names no species of ours, tapped away from to Kyogre, their cards showing `cps`, our
 * CP read as `tappedAt` as the card is tapped.
 */
function nicknamed(cps: readonly number[], tappedAt: number | null) {
  const { bench, events } = benchOf();
  const field = fieldOf(['Tyranitar', 'Kyogre', 'Giratina'], 0);
  const party = field.party.map((card, i) => ({ ...card, cp: cps[i] ?? null }));
  const tapped = { ...field, party, facing: { ...field.facing, own: { ...field.facing.own, cp: tappedAt } } };

  bench.newcomer(0, true);
  bench.decide({ ...tapped, now: 3_000 });
  bench.tapped({ ...tapped, now: 3_000 }, tapped.moves);

  return { bench, events, party };
}

// Near a league's cap, two of ours can share a CP, which then tells neither: with no type icon read, the labels do.
test.each([
  ['Kyogre’s', 'Blizzard', 'took'],
  ['Tyranitar’s', 'Stone Edge', 'refused'],
] as const)('judges a switch between two of the same CP by %s label', (_, label, kind) => {
  const { bench, party } = nicknamed([2400, 2400], 2400);

  expect(bench.judge(hud(null, 2400), 5_000, party, 5_000), 'no label read').toBe(undefined);
  expect(bench.switching).toBe(true);
  expect(bench.judge(hud(null, 2400, new Map([[0.31, label]])), 6_000, party, 6_000)?.kind).toBe(kind);
});

// Where the CPs tell neither, our type icons do, drawn in either order: Kyogre is Water, Tyranitar Dark and Rock. A
// typing neither card's species has, Giratina's here, tells nothing.
test.each([
  [['Water'], 'took'],
  [['Rock', 'Dark'], 'refused'],
  [['Ghost', 'Dragon'], undefined],
] as const)('judges a switch between two of the same CP by our type icons showing %j', (types, kind) => {
  const { bench, party } = nicknamed([2400, 2400], 2400);

  expect(bench.judge(hud(null, 2400, new Map(), types), 5_000, party, 5_000)?.kind).toBe(kind);
});

// Our CP unread as the card is tapped, as Palkia's `CP 44673` was, the cards' CPs stand for it.
test.each([
  [2350, 'took'],
  [2400, 'refused'],
  [2380, undefined],
] as const)('judges a switch tapped with our CP unread by the card showing CP %i', (cp, kind) => {
  const { bench, party } = nicknamed([2400, 2350], null);

  expect(bench.judge(hud(null, cp), 5_000, party, 5_000)?.kind).toBe(kind);
});

// Nicknamed, the same CP on both cards and neither type icon nor label read, read after read, the switch is told by
// nothing: taken to have gone through, as the tap took it, rather than holding back every decision until ours faints.
test('takes a switch no read tells as gone through after three reads', () => {
  const { bench, events, party } = nicknamed([2400, 2400], 2400);
  const untold = hud(null, 2400);

  expect(bench.judge(untold, 4_000, party, 4_000), 'read too soon').toEqual({ kind: 'early', due: 4_500 });
  expect(bench.judge(untold, 5_000, party, 5_000)).toBe(undefined);
  expect(bench.judge(untold, 8_000, party, 8_000)).toBe(undefined);
  expect(bench.switching).toBe(true);
  expect(bench.judge(untold, 11_000, party, 11_000)).toEqual({ kind: 'took' });
  expect(bench.switching).toBe(false);
  expect(events.at(-1)).toBe('own: Kyogre taken as sent in: none of 3 reads told whether it was');
});

/** Giratina out against Salamence, Dragon Pulse lit, switched to Kyogre and banking Dragon Pulse on the bench. */
function giratinaBanked() {
  const { bench, events } = benchOf();
  const party = ['Giratina', 'Kyogre', 'Tyranitar'];
  const field = fieldOf(party, 0, { moves: new Map([[0.31, 'Dragon Pulse']]), lit: [0.31] });

  bench.newcomer(0, true);
  bench.decide({ ...field, now: 3_000 });
  expect(bench.chosen?.slot).toBe(1);
  bench.tapped({ ...field, now: 3_000 }, field.moves);

  return { bench, events, party };
}

/** Salamence all but fainted with no shield left: Dragon Pulse finishes it. */
const SALAMENCE_LOW: Partial<Field> = { hp: { own: 1, opponent: 0.05 }, shields: { ours: 2, theirs: 0 } };

test('sends in after a faint the slot whose banked energy finishes the opponent', () => {
  const { bench, party } = giratinaBanked();

  expect(bench.judge(hud('Kyogre'), 5_000, cards(party), 5_000)).toEqual({ kind: 'took' });
  expect(bench.next(fieldOf(party, 1, SALAMENCE_LOW), new Set([1]))).toEqual({
    slot: 0,
    why: 'its banked Dragon Pulse finishes Salamence',
  });
});

// Neither is safe from every move a Mega Mewtwo Y may hold, and Kyogre hits it harder.
test('sends in after a faint by the moves the banner has named', () => {
  const { bench } = benchOf();
  const party = ['Latias', 'Kyogre', 'Zacian'];
  const facing = { ...fieldOf(party, 0).facing, opponent: { species: 'Mega Mewtwo Y', cp: 2480 } };
  const next = (seen?: Set<string>) => bench.next(fieldOf(party, 0, { facing, seen }), new Set([0]))?.slot;

  expect(next()).toBe(1);
  expect(next(new Set(['Thunderbolt']))).toBe(2);
});

// Nicknamed with no CP, type icon or label read, the switch is taken to have gone through, so Giratina is on the bench
// as the tap left it, with Dragon Pulse banked.
test('keeps what a switch taken to have gone through banked', () => {
  const { bench, party } = giratinaBanked();

  for (const at of [5_000, 8_000, 11_000]) {
    bench.judge(hud(null), at, cards(party), at);
  }

  expect(bench.switching).toBe(false);
  expect(bench.next(fieldOf(party, 1, SALAMENCE_LOW), new Set([1]))).toEqual({
    slot: 0,
    why: 'its banked Dragon Pulse finishes Salamence',
  });
});

// Tapped away from at 3s, Giratina is the one that fainted for 2s, the switch never having taken, and our switch timer
// does not run: Tyranitar, sent in, counters Salamence with Kyogre. Later, which of the two fainted cannot be told, and
// the timer is taken to run. Either way Giratina is not trusted to have Dragon Pulse banked.
test.each([
  ['just after the tap', 4_999, 0, 1],
  ['later', 5_000, undefined, undefined],
])('keeps nothing banked by a switch a faint overtakes: %s', (_, at, gone, counter) => {
  const { bench, party } = giratinaBanked();

  expect(bench.fainted(at)).toBe(gone);
  expect(bench.switching).toBe(false);
  expect(bench.next(fieldOf(party, 1, SALAMENCE_LOW), new Set([1]))).toEqual(
    nextOut(DATA, cards(party), new Set([1]), { species: 'Salamence' }, null),
  );

  bench.newcomer(8_000, true);
  bench.decide(fieldOf(party, 2, { now: 10_000, fainted: new Set([0]) }));
  expect(bench.chosen?.slot).toBe(counter);
});

// Kyogre's Blizzard would finish Salamence but for its last shield, which Giratina's banked Dragon Pulse draws.
test('draws a shield with energy banked on the bench once the switch timer allows', () => {
  const { bench, party } = giratinaBanked();
  const field = fieldOf(party, 1, {
    hp: { own: 1, opponent: 0.05 },
    shields: { ours: 2, theirs: 1 },
    moves: new Map([[0.31, 'Blizzard']]),
    lit: [0.31],
  });

  expect(bench.judge(hud('Kyogre'), 5_000, field.party, 5_000)).toEqual({ kind: 'took' });

  bench.decide({ ...field, now: 47_999 });
  expect(bench.chosen, 'the switch timer from Kyogre going in').toBe(undefined);

  bench.decide({ ...field, now: 48_000 });
  expect(bench.chosen).toMatchObject({ slot: 0, strip: true });
  expect(bench.chosen?.why).toMatch(/^Giratina has Dragon Pulse banked to draw Salamence's shield; Blizzard /);
});

/**
 * Zacian banks Play Rough as Kyogre counters an Entei switched in, and Kyogre banks Surf as Tyranitar counters a Mega
 * Mewtwo Y switched in after it. Tyranitar's Crunch would finish Mewtwo but for its last shield. Kyogre hits it harder,
 * but Thunderbolt is super effective against Kyogre, and nothing Mewtwo has is against Zacian.
 */
test('draws a shield with one safe from the two moves the opponent has thrown', () => {
  const { bench } = benchOf();
  const party = ['Kyogre', 'Zacian', 'Tyranitar'];
  const zacian = fieldOf(party, 1, {
    ...against('Zacian', 'Entei'),
    now: 3_000,
    moves: new Map([[0.31, 'Play Rough']]),
    lit: [0.31],
  });
  const kyogre = fieldOf(party, 0, {
    ...against('Kyogre', 'Mega Mewtwo Y'),
    now: 53_000,
    moves: new Map([[0.31, 'Surf']]),
    lit: [0.31],
    seen: HELD,
  });
  const tyranitar = fieldOf(party, 2, {
    ...against('Tyranitar', 'Mega Mewtwo Y'),
    now: 103_000,
    hp: { own: 1, opponent: 0.05 },
    shields: { ours: 2, theirs: 1 },
    moves: new Map([[0.31, 'Crunch']]),
    lit: [0.31],
    seen: HELD,
  });

  bench.newcomer(0, true);
  bench.decide(zacian);
  expect(bench.chosen?.slot).toBe(0);
  bench.tapped(zacian, zacian.moves);
  bench.judge(hud('Kyogre'), 5_000, zacian.party, 5_000);

  bench.newcomer(50_000, true);
  bench.decide(kyogre);
  expect(bench.chosen?.slot).toBe(2);
  bench.tapped(kyogre, kyogre.moves);
  bench.judge(hud('Tyranitar'), 55_000, kyogre.party, 55_000);

  bench.decide(tyranitar);
  expect(bench.chosen).toMatchObject({ slot: 1, strip: true });
});

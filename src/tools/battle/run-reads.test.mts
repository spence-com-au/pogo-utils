/**
 * Reading the battle through the opponent's charged move, a flash or a countdown, and dropping reads a switch or the
 * battle's end leaves stale.
 */

import type { GameData } from '../../core/game-master.mts';
import type { Point } from '../../core/layout.mts';
import type { Image } from '../../core/png.mts';
import type { Mode } from './menus.mts';
import {
  battleAndBack,
  cut,
  DATA,
  disc,
  fightThen,
  FIRST_BALL,
  fixture,
  masterParty,
  minigameNoneFainted,
  OCR_MS,
  painted,
  pasted,
  play,
  recorder,
  RED,
  type Scene,
  scripted,
  SELECTION,
  sneaking,
  THEIR_BALLS,
  ULTRA,
  unnamed,
  withSpecies,
  xerneas,
} from './node/test-run.mts';
import { readBattle } from './read.mts';
import { pokemonLeft, recognise } from './recognise.mts';
import { expect, test } from 'vitest';

/**
 * The opponent throws, and its move plays out after the shield prompt, the HUD up and none of our buttons drawn:
 * nothing is touched, and our energy is held as it was. In a kept run, swipes landed through Garchomp's Sand Tomb and
 * the `Get Ready!` of ours after it.
 */
test('touches nothing and holds our energy through the opponent’s charged move', async () => {
  const { strokes, told } = await fightThen({
    next: {
      frame: fixture('shield-pixel8'),
      tap: { at: [0.5, 0.83], to: 'playing' },
      lasts: { ms: 1500, to: 'playing' },
    },
    playing: { frame: unnamed(), lasts: { ms: 3000, to: 'won' } },
  });
  const fought = told.filter(({ screen }) => screen === 'battle').at(-1)?.energy;

  expect(fought).toBeGreaterThan(0);
  expect(strokes.filter(({ scene }) => scene === 'playing')).toEqual([]);
  expect(new Set(told.filter(({ screen }) => screen === 'playing').map(({ energy }) => energy))).toEqual(
    new Set([fought]),
  );
});

/**
 * The opponent's charged move takes our Giratina from 76% to 8%, its last frames drawing the bars with the HUD still
 * hidden, as X-Scissor's did on our Kyogre in a ranked run, where Surf was held on the HP from before it.
 */
test('decides on our HP from after the opponent’s charged move, from the fight’s first frame back', async () => {
  const { scenes, ours } = sneaking([76], { lasts: { ms: 2000, to: 'won' } });
  const hidden = painted(ours(8), [90, 150, 220], [0, 0, 1, 0.3], [0, 1.7, 1, 760 / 360]);
  const { phone, clock, visits } = scripted(
    {
      ...scenes,
      fight: { frame: ours(76), lasts: { ms: 2000, to: 'hidden' } },
      hidden: { frame: hidden, lasts: { ms: 500, to: 'back' } },
      back: { frame: ours(8), lasts: { ms: 1000, to: 'won' } },
    },
    'training',
  );
  const told: { at: number; hp: number }[] = [];

  await play(phone, { mode: ULTRA, count: 1 }, clock, {
    ...recorder(),
    status: ({ fight }) => {
      if (fight?.own.hp != null) {
        told.push({ at: clock.now(), hp: Math.round(fight.own.hp * 100) });
      }
    },
  });

  const [back = Infinity, won = Infinity] = ['back', 'won'].map((name) => visits.find((v) => v.scene === name)?.at);
  const hps = (from: number, to: number) => new Set(told.filter(({ at }) => at >= from && at < to).map(({ hp }) => hp));

  expect(recognise(hidden)).toBe('other');
  expect(hps(0, back)).toEqual(new Set([76]));
  expect(hps(back, won)).toEqual(new Set([8]));
});

/**
 * Straight from the fight, a frame of the HUD with none of our charged moves' names drawn, as a fast move's flash over
 * the foot of the screen leaves: Lugia's hid them for up to 0.46s at a time in a kept run, the fight going on beneath.
 * It is swiped as the fight for `FLASH_MS`, and no longer.
 */
test('fights on through a flash that hides our buttons’ names for a moment', async () => {
  const { strokes } = await fightThen({ next: { frame: unnamed(), lasts: { ms: 3000, to: 'won' } } });
  const flash = strokes.filter(({ scene }) => scene === 'next').map(({ at }) => at);

  expect(flash.length).toBeGreaterThan(0);
  expect(Math.max(...flash) - Math.min(...flash)).toBeLessThan(600);
});

const XERNEAS_LIT = 'charged-pixel8-xerneas-not-very-effective';

/**
 * Xerneas with `energy` on its buttons, Moonblast's, costing 50, and Close Combat's, costing 45, unless `closeCombat`
 * says otherwise, and both their names under them, from a frame that shows Moonblast's too.
 */
function filled(energy: number, closeCombat = energy) {
  const discs = painted(
    painted(xerneas(), [200, 120, 190], disc(0.31, energy, 50)),
    [190, 60, 80],
    disc(0.69, closeCombat, 45),
  );

  return pasted(discs, fixture(XERNEAS_LIT), [0, 745 / 360, 1, 802 / 360]);
}

const GBL: Mode = { mode: 'gbl', league: 'master' };

/** How long each swipe at `scene` came after it was first shown, in milliseconds. */
function swipesAt(scene: string, { strokes, visits }: Awaited<ReturnType<typeof fightThen>>) {
  const from = visits.find((visit) => visit.scene === scene)?.at ?? NaN;

  return strokes.filter((stroke) => stroke.scene === scene).map(({ at }) => at - from);
}

/** Xerneas at 39 energy for `ms`, then with both buttons lit until one is tapped. */
const lightsIn = (ms: number): Record<string, Scene> => ({
  filling: { frame: filled(39), lasts: { ms, to: 'lit' } },
  lit: {
    frame: pasted(xerneas(), fixture(XERNEAS_LIT), [0.1, 1.86, 0.9, 2.16]),
    tap: [
      { at: [0.31, 0.895], to: 'minigame' },
      { at: [0.69, 0.895], to: 'minigame' },
    ],
  },
  minigame: minigameNoneFainted(),
});

/**
 * Geomancy lands every 1.5s and gains 13 energy, so from 39 the next lights both buttons. The fight is swiped at until
 * that fast move is surely under way, and then not until the throw is tapped: another begun before the tap is waited
 * out by the throw, as 17 of 39 were in two recorded sets that swiped to within 0.39s of the light.
 */
test.each<[string, Record<string, Scene>]>([
  ['as our energy rises', { next: { frame: filled(26), lasts: { ms: 1500, to: 'filling' } } }],
  [
    'as the fight comes back',
    {
      next: { frame: filled(39), lasts: { ms: 1500, to: 'shield' } },
      shield: {
        frame: fixture('shield-pixel8'),
        tap: { at: [0.5, 0.83], to: 'filling' },
        lasts: { ms: 1500, to: 'filling' },
      },
    },
  ],
])('swipes for no fast move past the one about to light a button, begun %s', async (_, before) => {
  const fought = await fightThen({ ...before, ...lightsIn(1500) }, { mode: GBL });

  expect(fought.told.map(({ energy }) => energy)).toContain(39);
  expect(Math.max(...swipesAt('filling', fought)), 'until it is under way').toBeGreaterThan(500);
  expect(Math.max(...swipesAt('filling', fought)), 'and no longer').toBeLessThan(900);
  expect(swipesAt('lit', fought)).toEqual([]);
  expect(fought.visits.map(({ scene }) => scene)).toContain('minigame');
});

/**
 * A ring painted across the HUD, read as `other`, and then across our buttons' names, read as `playing`, stands for a
 * fast move's artwork running down the screen, as Snarl's rings do. The fight goes on beneath, so the fast move under
 * way is timed from when it began and not from when the artwork has gone.
 */
test('times the fast move about to light a button through artwork that hides the fight for a moment', async () => {
  const ring = (top: number) => painted(filled(39), [170, 80, 210], [0, top, 1, top + 0.08]);
  const [atHud, atNames] = [ring(0.14), ring(2.08)];
  const fought = await fightThen(
    {
      next: { frame: filled(26), lasts: { ms: 1500, to: 'risen' } },
      risen: { frame: filled(39), lasts: { ms: 400, to: 'atHud' } },
      atHud: { frame: atHud, lasts: { ms: 80, to: 'atNames' } },
      atNames: { frame: atNames, lasts: { ms: 80, to: 'filling' } },
      ...lightsIn(940),
    },
    { mode: GBL },
  );
  const risen = fought.visits.find(({ scene }) => scene === 'risen')?.at ?? NaN;
  const filling = fought.visits.find(({ scene }) => scene === 'filling')?.at ?? NaN;

  expect([atHud, atNames].map(recognise)).toEqual(['other', 'playing']);
  expect(Math.max(...swipesAt('filling', fought)) + filling - risen, 'until it is under way').toBeGreaterThan(500);
  expect(Math.max(...swipesAt('filling', fought)) + filling - risen, 'and no longer').toBeLessThan(900);
  expect(swipesAt('lit', fought)).toEqual([]);
  expect(fought.visits.map(({ scene }) => scene)).toContain('minigame');
});

/** The game master with Geomancy a fast move of `turns`, each 0.5s. */
const geomancyOf = (turns: number): GameData => ({
  ...DATA,
  combat: { ...DATA.combat, Geomancy: { ...DATA.combat.Geomancy, turns } } as GameData['combat'],
});

/** One turn, as Dragon Breath and Water Gun are. */
const QUICK_GEOMANCY = geomancyOf(1);

test('stops swiping before a fast move of one turn lights a button', async () => {
  const fought = await fightThen(
    { next: { frame: filled(26), lasts: { ms: 1500, to: 'filling' } }, ...lightsIn(500) },
    { mode: GBL, data: QUICK_GEOMANCY },
  );

  expect(Math.max(...swipesAt('filling', fought))).toBeLessThan(400);
  expect(swipesAt('lit', fought)).toEqual([]);
  expect(fought.visits.map(({ scene }) => scene)).toContain('minigame');
});

/**
 * From 33 the next Geomancy lights Close Combat, costing 45, and not Moonblast, costing 50 and chosen: it is swiped for
 * no more either, a move not chosen being thrown as it lights to finish the opponent or before we faint. Lit and not
 * thrown, it is swiped past at once.
 */
test('stops swiping for a button about to light that is not the one chosen', async () => {
  const closeCombat = [205 / 360, 670 / 360, 292 / 360, 755 / 360] as const;
  const lit = pasted(filled(46), fixture(XERNEAS_LIT), closeCombat);
  const fought = await fightThen(
    {
      next: { frame: filled(20), lasts: { ms: 1500, to: 'filling' } },
      filling: { frame: filled(33), lasts: { ms: 1500, to: 'lit' } },
      lit: { frame: lit, lasts: { ms: 1500, to: 'won' } },
    },
    { mode: GBL },
  );

  expect(fought.told.findLast(({ screen }) => screen === 'battle')?.throwing).toBe('Moonblast');
  expect(Math.max(...swipesAt('filling', fought))).toBeLessThan(900);
  expect(Math.min(...swipesAt('lit', fought))).toBeLessThan(200);
});

/**
 * From 33 a Geomancy that reads as 43 lights neither button, Close Combat costing 45: the swipes begin again for the
 * next, well before the 1s past when the light was due that a late one is given. However late it is read, nothing was
 * swiped while it was waited on, so no other is under way to wait for.
 */
test.each([
  ['on time', 3, 1300],
  ['late', 2, 1640],
])('swipes on once the fast move waited on has landed %s and lit nothing', async (_, turns, ms) => {
  const fought = await fightThen(
    {
      next: { frame: filled(20), lasts: { ms: 1500, to: 'filling' } },
      filling: { frame: filled(33), lasts: { ms, to: 'short' } },
      short: { frame: filled(43), lasts: { ms: 1500, to: 'won' } },
    },
    { mode: GBL, data: geomancyOf(turns) },
  );

  expect(Math.max(...swipesAt('filling', fought)), 'waited on').toBeLessThan(900);
  expect(Math.min(...swipesAt('short', fought)), 'until it is surely drawn').toBeGreaterThan(100);
  expect(Math.min(...swipesAt('short', fought)), 'and no longer').toBeLessThan(350);
});

/**
 * From 39 the next Geomancy lights both buttons 1.5s on, but it can land up to 0.9s late, and a swipe before it does
 * begins another, which the throw waits out. Where nothing lights by 1s past that, the swipes begin again.
 */
test('waits a second for a button that is late to light, and no longer', async () => {
  const fought = await fightThen(
    {
      next: { frame: filled(26), lasts: { ms: 1500, to: 'filling' } },
      filling: { frame: filled(39), lasts: { ms: 4000, to: 'won' } },
    },
    { mode: GBL },
  );
  const late = swipesAt('filling', fought).filter((at) => at > 900);

  expect(Math.min(...late)).toBeGreaterThan(2400);
  expect(Math.min(...late)).toBeLessThan(2750);
});

/** `frame` of the fight with both our shields spent. */
const unshielded = (frame: Image) => painted(frame, [111, 81, 118], [0.228, 0.2, 0.289, 0.218]);

/**
 * The opponent's charged move cuts a fast move of ours off 0.3s in, a 1s one as Psycho Cut is. The turn it was in is
 * played out, and the one left lights the button half a second after the fight comes back (#3422). Swiped at until
 * then, three of five such throws in two recorded sets went a whole fast move late.
 */
test.each<[string, string, (frame: Image) => Image]>([
  ['behind a shield prompt', 'shield-pixel8', (frame) => frame],
  ['with none of our shields left', 'other-pixel8-countdown', unshielded],
])('swipes for no fast move past one cut off by a charged move %s', async (_, theirs, shown) => {
  const fought = await fightThen(
    {
      next: { frame: shown(filled(26)), lasts: { ms: 1500, to: 'risen' } },
      risen: { frame: shown(filled(39)), lasts: { ms: 300, to: 'theirs' } },
      theirs: { frame: fixture(theirs), lasts: { ms: 3000, to: 'filling' } },
      ...lightsIn(500),
    },
    { mode: GBL, data: geomancyOf(2) },
  );

  expect(Math.max(...swipesAt('filling', fought)), 'one may begin another, were it lost').toBeLessThan(150);
  expect(swipesAt('lit', fought)).toEqual([]);
  expect(fought.visits.map(({ scene }) => scene)).toContain('minigame');
});

/**
 * A fast move of 1s, as Psycho Cut is, read as landing well past when it was due, and the next lighting the button
 * sooner after that than one could take (#3454): it was under way from when the first did land, or from when the swipes
 * went on again after waiting a second for that one.
 */
test.each([
  ['from when the one before was due', { from: 24, late: 1640, lit: 360 }],
  ['from when the swipes went on again', { from: 31, late: 2400, lit: 600 }],
])('swipes for no fast move past one under way %s', async (_, { from, late, lit }) => {
  const fought = await fightThen(
    {
      next: { frame: filled(from - 13), lasts: { ms: 1000, to: 'before' } },
      before: { frame: filled(from), lasts: { ms: late, to: 'filling' } },
      ...lightsIn(lit),
      filling: { frame: filled(from + 13), lasts: { ms: lit, to: 'lit' } },
    },
    { mode: GBL, data: geomancyOf(2) },
  );

  const last = Math.max(0, ...swipesAt('filling', fought));

  expect(last, 'until 0.4s before the light').toBeGreaterThan(lit - 600);
  expect(last, 'and no longer').toBeLessThan(lit - 300);
  expect(swipesAt('lit', fought)).toEqual([]);
  expect(fought.visits.map(({ scene }) => scene)).toContain('minigame');
});

/** As above, but the first having landed as late as it was read, the next lights the button a whole second after it. */
test('swipes on where a fast move read late is not followed sooner', async () => {
  const fought = await fightThen(
    {
      next: { frame: filled(11), lasts: { ms: 1000, to: 'before' } },
      before: { frame: filled(24), lasts: { ms: 1640, to: 'filling' } },
      ...lightsIn(1000),
      filling: { frame: filled(37), lasts: { ms: 1000, to: 'lit' } },
    },
    { mode: GBL, data: geomancyOf(2) },
  );
  const swipes = swipesAt('filling', fought);

  expect(Math.max(...swipes), 'once none has lit by 0.15s past the sooner').toBeGreaterThan(450);
  expect(Math.max(...swipes), 'and until the next is surely under way').toBeLessThan(750);
  expect(swipesAt('lit', fought)).toEqual([]);
});

/**
 * The HUD fades in as the fight comes back, and on its first frame a lit button can be too faint to be read as lit. A
 * swipe on that frame begins a fast move, which the throw then waits out.
 */
test.each([
  ['waits a moment for a button our energy affords to be read as lit', 46, 100, 350],
  ['swipes at once where our energy affords none', 39, 0, 100],
])('as the fight comes back, %s', async (_, energy, least, most) => {
  const fought = await fightThen(
    {
      next: { frame: filled(33), lasts: { ms: 1500, to: 'shield' } },
      shield: {
        frame: fixture('shield-pixel8'),
        tap: { at: [0.5, 0.83], to: 'back' },
        lasts: { ms: 1500, to: 'back' },
      },
      back: { frame: filled(energy), lasts: { ms: 1500, to: 'won' } },
    },
    { mode: GBL },
  );
  const first = Math.min(...swipesAt('back', fought));

  expect(first).toBeGreaterThanOrEqual(least);
  expect(first).toBeLessThan(most);
});

/**
 * The same after a flash that washed out our buttons for a moment, which is the fight going on: Mega Mewtwo Y's
 * Psystrike was swiped over so as a recorded GBL battle came back, 29ms before it lit.
 */
test('waits a moment for a button our energy affords to be read as lit after a flash', async () => {
  const fought = await fightThen(
    {
      next: { frame: filled(7), lasts: { ms: 1500, to: 'flash' } },
      flash: { frame: unnamed(), lasts: { ms: 300, to: 'back' } },
      back: { frame: filled(46), lasts: { ms: 1500, to: 'won' } },
    },
    { mode: GBL },
  );
  const first = Math.min(...swipesAt('back', fought));

  expect(swipesAt('flash', fought)).not.toEqual([]);
  expect(first).toBeGreaterThanOrEqual(100);
  expect(first).toBeLessThan(350);
});

/**
 * What `fightThen` fights on with for Xerneas to lead, its card's panel `held`, as it must where no label says which of
 * ours is out: Palkia's card, which leads, stands for it by `icons`.
 */
function xerneasLeads(held: Image): { scenes: Record<string, Scene>; icons: ReturnType<typeof withSpecies> } {
  const { select0, found0 } = masterParty();
  const frame = fixture('menu-pixel8-selection');

  return {
    scenes: {
      select0: { frame, ...select0, search: [{ text: '716&cp4673-4790', to: 'found0' }] },
      found0: { frame: fixture('menu-pixel8-search-palkia'), ...found0, hold: { at: SELECTION.first, shows: held } },
    },
    icons: withSpecies({ Palkia: 'Xerneas' }),
  };
}

/**
 * Garchomp's Dragon Tail is not very effective on Xerneas, which the game says over our bar at each hit, and its Mud
 * Shot is neither, of which the game says nothing. With the text painted over, the same hits are Mud Shot's.
 */
test.each([
  ['NOT VERY EFFECTIVE...', [], 'Dragon Tail'],
  ['nothing', [[0, 225 / 360, 145 / 360, 238 / 360]], 'Mud Shot'],
])('with %s said over our bar of each hit, their fast move is told from that', async (_, over, fast) => {
  const at = (px: number) =>
    painted(
      painted(painted(xerneas(), [90, 130, 160], ...over), RED, [22 / 360, 242 / 360, 122 / 360, 248 / 360]),
      [22, 31, 36],
      [(22 + px) / 360, 242 / 360, 122 / 360, 248 / 360],
    );
  const hits = [18, 16, 14, 12, 10].map((px, i): [string, Scene] => [
    `hit ${i}`,
    { frame: at(px), lasts: { ms: 1000, to: i < 4 ? `hit ${i + 1}` : 'won' } },
  ]);
  const { phone, clock } = scripted(
    { ...masterParty(), fight: { frame: at(20), lasts: { ms: 1000, to: 'hit 0' } }, ...Object.fromEntries(hits) },
    'party',
  );
  const report = recorder();

  await play(phone, { mode: { mode: 'training', leader: 'blanche', league: 'master' }, count: 1 }, clock, report);

  expect(report.fights.at(-1)?.energy?.fast).toBe(fast);
});

/** The game master with Close Combat costing 25, so that a second fill of its lit button shows the energy for it. */
const CHEAP_CLOSE_COMBAT: GameData = {
  ...DATA,
  combat: { ...DATA.combat, 'Close Combat': { ...DATA.combat['Close Combat'], energy: -25 } } as GameData['combat'],
};

/**
 * The same with neither label read, both crossed out throughout, as Mega Mewtwo Y's went unread for its first 12s out
 * in a recorded GBL battle: 42 energy fills Moonblast's button 42/50 and Close Combat's, lit, 17/25 over again, and 22
 * fills them 22/50 and 22/25. Whichever button is whose, the first can only be past 25 energy.
 */
test.each([
  ['waits a moment for a button our energy affords to be read as lit', 42, 17, 100, 350],
  ['swipes at once where our energy affords none', 22, 22, 0, 100],
])('as the fight comes back with our labels not read yet, %s', async (_, energy, second, least, most) => {
  const crossed = (image: Image) => painted(image, [20, 26, 30], [0, 760 / 360, 1, 766 / 360]);
  const { scenes, icons } = xerneasLeads(fixture('menu-pixel8-held-xerneas'));
  const fought = await fightThen(
    {
      ...scenes,
      fight: { frame: crossed(filled(7, 7 * (45 / 25))), lasts: { ms: 3000, to: 'shield' } },
      shield: {
        frame: fixture('shield-pixel8'),
        tap: { at: [0.5, 0.83], to: 'back' },
        lasts: { ms: 1500, to: 'back' },
      },
      back: { frame: crossed(filled(energy, second * (45 / 25))), lasts: { ms: 1500, to: 'won' } },
    },
    { mode: GBL, data: CHEAP_CLOSE_COMBAT, icons },
  );
  const first = Math.min(...swipesAt('back', fought));

  expect(first).toBeGreaterThanOrEqual(least);
  expect(first).toBeLessThan(most);
});

/**
 * Close Combat's label painted out throughout, as Psystrike's went unread on Mega Mewtwo Y in a recorded GBL set: its
 * button is known for it by the card, whose other move Moonblast's label names, and is waited on as if read.
 */
test('goes by the card for the one button whose label is not read', async () => {
  const unread = (image: Image) => painted(image, [20, 26, 30], [0.52, 750 / 360, 1, 780 / 360]);
  const fought = await fightThen(
    {
      fight: { frame: unread(filled(7)), lasts: { ms: 3000, to: 'next' } },
      next: { frame: unread(filled(20)), lasts: { ms: 1500, to: 'filling' } },
      filling: { frame: unread(filled(33)), lasts: { ms: 1500, to: 'won' } },
    },
    { mode: GBL },
  );

  expect(fought.told.map(({ energy }) => energy)).toContain(33);
  expect(Math.max(...swipesAt('filling', fought).filter((at) => at < 1400))).toBeLessThan(900);
});

/**
 * The same with neither label read, both crossed out throughout: Close Combat, 45 energy to Moonblast's 50, lights
 * first, and is not what hits Garchomp hardest. In a recorded GBL battle Mega Mewtwo Y so threw the first move to light
 * at a Zacian that the next would have finished (#3819).
 */
test('holds for the move worth the most with no label read, by the order of the card’s', async () => {
  const crossed = (image: Image) => painted(image, [20, 26, 30], [0, 760 / 360, 1, 766 / 360]);
  const lit = (left: number) => crossed(pasted(filled(45), fixture(XERNEAS_LIT), [left, 1.85, 1, 802 / 360]));
  const { scenes, icons } = xerneasLeads(fixture('menu-pixel8-held-xerneas'));
  const { events } = await fightThen(
    {
      ...scenes,
      fight: { frame: crossed(filled(20)), lasts: { ms: 3000, to: 'one' } },
      one: { frame: lit(0.5), tap: { at: [0.69, 0.895], to: 'minigame' }, lasts: { ms: 1500, to: 'both' } },
      both: { frame: lit(0), tap: { at: [0.31, 0.895], to: 'minigame' } },
      minigame: minigameNoneFainted(),
    },
    { mode: GBL, icons },
  );

  expect(events.filter((event) => event.startsWith('own: threw'))).toEqual(['own: threw Moonblast']);
});

/**
 * The same with Moonblast's label drawn `px` right of its own button and none under it: under Close Combat's, as OCR
 * placed Focus Blast's under Psystrike's button in a GBL battle recorded on a Pixel 11 Pro XL (#3830), or between the
 * two, as it placed Behemoth Blade's in another. Close Combat lights first, and is not taken for Moonblast, nor for a
 * move unknown.
 */
test.each([
  ['under another button', 137],
  ['between the buttons', 68],
])('goes by the card where a label of its own is read %s', async (_, px) => {
  const misplaced = (image: Image) => {
    const clear = painted(image, [20, 26, 30], [0, 758 / 360, 1, 778 / 360]);

    for (let y = 758; y < 778; y++) {
      const [start, end] = [60, 165].map((x) => (y * image.width + x) * 4);

      clear.data.set(image.data.subarray(start, end), (y * image.width + 60 + px) * 4);
    }

    return clear;
  };

  const lit = (left: number) => misplaced(pasted(filled(45), fixture(XERNEAS_LIT), [left, 1.85, 1, 802 / 360]));
  const { scenes, icons } = xerneasLeads(fixture('menu-pixel8-held-xerneas'));
  const { events, visits } = await fightThen(
    {
      ...scenes,
      fight: { frame: misplaced(filled(20)), lasts: { ms: 4000, to: 'one' } },
      one: { frame: lit(0.5), tap: { at: [0.69, 0.895], to: 'minigame' }, lasts: { ms: 1500, to: 'both' } },
      both: { frame: lit(0), tap: { at: [0.31, 0.895], to: 'minigame' } },
      minigame: minigameNoneFainted(),
    },
    { mode: GBL, icons },
  );

  expect(visits.map(({ scene }) => scene)).toContain('both');
  expect(events.filter((event) => event.startsWith('own: threw'))).toEqual(['own: threw Moonblast']);
});

/**
 * Xerneas with one button, in the middle, at `energy` of Close Combat's 45, or lit without: Shadow Sneak's off a Pixel
 * 4 XL's frame, set on the same foot, whose label is no move of Xerneas's and so names none.
 */
function alone(energy?: number) {
  const middle = [0.38, 802 / 360 - 0.34, 0.62, 802 / 360 - 0.14];
  const sneak = fixture('charged-shadow-sneak');
  const above = xerneas().data.subarray(0, (802 - sneak.height) * sneak.width * 4);
  const footed = { ...sneak, height: 802, data: new Uint8Array([...above, ...sneak.data]) };
  const lit = pasted(xerneas(), footed, [0, 1.85, 1, 802 / 360]);

  return energy === undefined
    ? lit
    : painted(painted(lit, [40, 44, 52], middle), [190, 60, 80], disc(0.499, energy, 45));
}

/**
 * Our move's label can take seconds to be read once one is sent in, five for Zamazenta in a recorded GBL battle. A card
 * whose second charged move is locked says which move the one button is until then. Palkia's card, which leads, stands
 * for Xerneas's.
 */
test('goes by the one move on our card until its button’s label is read', async () => {
  const { scenes, icons } = xerneasLeads(cut(fixture('menu-pixel8-held-xerneas'), 0.4035, 0.5375));
  const fought = await fightThen(
    {
      ...scenes,
      fight: { frame: alone(13), lasts: { ms: 3000, to: 'next' } },
      next: { frame: alone(26), lasts: { ms: 1500, to: 'filling' } },
      filling: { frame: alone(39), lasts: { ms: 1500, to: 'lit' } },
      lit: { frame: alone(), tap: { at: [0.499, 0.895], to: 'minigame' } },
      minigame: minigameNoneFainted(),
    },
    { mode: GBL, icons },
  );

  expect(fought.told.map(({ energy }) => energy)).toContain(39);
  expect(Math.max(...swipesAt('filling', fought))).toBeLessThan(900);
  expect(swipesAt('lit', fought)).toEqual([]);
  expect(fought.events).toContainEqual(expect.stringMatching(/^own: threw Close Combat/));
});

/**
 * Against a Team Leader no throw waits a fast move out, and a pause can keep the one that lights the button from
 * beginning.
 */
test('swipes on until a button lights against a Team Leader', async () => {
  const fought = await fightThen({
    next: { frame: filled(26), lasts: { ms: 1500, to: 'filling' } },
    filling: { frame: filled(39), lasts: { ms: 1500, to: 'won' } },
  });

  expect(Math.max(...swipesAt('filling', fought))).toBeGreaterThan(1300);
});

/**
 * The game master with Entei's base attack 3 higher, which leaves a rank-1 Entei at CP 4163 built as before but for
 * its attack, ~214 to the ~212 of a rank-1 Kyogre at CP 3813: Entei then wins CMP, where it loses it to its ~211.
 */
const ENTEI_STRONGER: GameData = {
  ...DATA,
  forms: DATA.forms.map((form) => (form.species === 'Entei' ? { ...form, attack: form.attack + 3 } : form)),
};

/**
 * Kyogre, CP 3813, against Entei, CP 4163, in Master League, both sides' shields painted spent and Hydro Pump's button
 * painted unlit: Hydro Pump is held for, worth more per energy into Entei, with Avalanche lit. Giratina's icon stands
 * for Kyogre on the party screen, as `mirror`'s does for Entei, so that the card the moves under the buttons fit names
 * ours. Our bar, repainted, loses 4 points to each of Entei's fast moves, counted as Fire Spin's 10 energy, from 60%:
 * one for its 3 turns, each on our bar half a second before the time since the battle's first frame allows for it.
 * Overheat, 55 energy, would take ~42% of a rank-1 Kyogre, fainting us from 46% down; Scorching Sands, 50, ~35%, from
 * 38%. After 4 hits, at 44%, 40 energy and one more for the count afford only Scorching Sands, and Overheat only with
 * one more again; after 5, at 40%, Overheat. Losing CMP, Avalanche goes after 4; winning it, after 5, the throw it
 * saved told after 4. With our CP painted out, ours goes by the lower one on its card, which Scorching Sands faints
 * sooner: Avalanche goes after 3.
 */
test.each([
  [
    'loses',
    ENTEI_STRONGER,
    'hit4',
    [
      'own: threw Avalanche: Entei wins CMP (atk ~214 v ~212), Overheat affordable after one more Fire Spin; not holding for Hydro Pump',
    ],
  ],
  [
    'wins',
    DATA,
    'hit5',
    [
      'own: not throwing Avalanche yet: Kyogre wins CMP (atk ~212 v ~211), Overheat affordable after one more Fire Spin',
      'own: threw Avalanche: Overheat would faint us, 60 energy affords it; not holding for Hydro Pump',
    ],
  ],
  [
    'loses, by its card’s CP with the HUD’s unread,',
    DATA,
    'hit3',
    [
      'own: threw Avalanche: Entei wins CMP (atk ~211 v ~168), Scorching Sands affordable after one more Fire Spin; not holding for Hydro Pump',
    ],
    [0.27, 0.148, 0.315, 0.185],
  ],
])('where ours %s CMP, a fainting move is feared a fast move sooner', async (_, data, tapped, said, hidden = []) => {
  const icons = withSpecies({ Giratina: 'Kyogre' });
  const spent = painted(
    fixture('charged-two-both'),
    [111, 81, 118],
    [0.23, 0.2027, 0.242, 0.2153],
    [0.7, 0.195, 0.78, 0.222],
  );
  const named = hidden.length > 0 ? painted(spent, [244, 249, 251], hidden) : spent;
  const unlit = painted(named, [107, 105, 112], [68 / 360, 635 / 360, 152 / 360, 676 / 360]);
  const ours = (px: number) =>
    painted(
      painted(unlit, [10, 45, 80], [22 / 360, 201 / 360, 122 / 360, 207 / 360]),
      [25, 255, 190],
      [22 / 360, 201 / 360, (22 + px) / 360, 207 / 360],
    );
  const names = Array.from({ length: 8 }, (_, i) => (i === 0 ? 'fight' : `hit${i}`));
  const hits = names.map((name, i): [string, Scene] => [
    name,
    {
      frame: ours(60 - 4 * i),
      tap: { at: [0.69, 0.889], to: 'minigame' },
      lasts: { ms: i === 0 ? 1000 : 1500, to: names[i + 1] ?? 'won' },
    },
  ]);
  const { phone, clock, taps } = scripted(
    { ...battleAndBack(), minigame: minigameNoneFainted(), ...Object.fromEntries(hits) },
    'party',
  );
  const report = recorder();

  await play(
    phone,
    { mode: { mode: 'training', leader: 'blanche', league: 'master' }, data, icons, count: 1 },
    clock,
    report,
  );

  expect(taps.filter((scene) => names.includes(scene))).toEqual([tapped]);
  expect(report.events.filter((line) => /^own: (threw|not throwing)/.test(line))).toEqual(said);
});

/**
 * The countdown before the fight drawn over the opponent's full bar, its 2 across the middle and then its 1 over the
 * left end, which read the bar 22% and then 78%: a drop for our hits and a rise for a newcomer of theirs. Neither is
 * read, and the opponent's HP is first decided on off the fight's own bar.
 */
test('reads none of the opponent’s bar through the countdown drawn over it', async () => {
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      two: { frame: fixture('battle-countdown-two'), lasts: { ms: 1000, to: 'one' } },
      one: { frame: fixture('battle-countdown-one'), lasts: { ms: 1000, to: 'fight' } },
      fight: { frame: fixture('battle-deoxys'), swipes: { count: 10, to: 'won' } },
    },
    'two',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(new Set(report.fights.map(({ opponent }) => opponent.hp && Math.round(opponent.hp * 100)))).toEqual(
    new Set([null, 99]),
  );
});

/**
 * The opponent sends in another Pokémon with the HUD up throughout: Entei at 28% gives way to Salamence at 43%. A bar
 * of theirs fuller than before is a newcomer's, HP never coming back, so its name is read again at once rather than the
 * departed Entei's standing for up to `READ_MS`, its hits counted to Entei's energy. Until that read is back, as at the
 * battle's start, the opponent is named as nobody.
 */
test('reads the opponent again the moment a fuller bar says it was switched', async () => {
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: fixture('battle-crunch-entei'), swipes: { count: 3, to: 'newcomer' } },
      newcomer: { frame: fixture('battle-crunch-salamence'), swipes: { count: 10, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  const newcomer = report.fights.filter(({ opponent }) => opponent.hp !== null && Math.round(opponent.hp * 100) === 43);

  expect(new Set(report.fights.map(({ opponent }) => opponent.species))).toEqual(new Set([null, 'Entei', 'Salamence']));
  expect(newcomer.length).toBeGreaterThan(0);
  expect(new Set(newcomer.map(({ opponent }) => opponent.species))).toEqual(new Set([null, 'Salamence']));
  expect(report.events, 'told, as a switch read the slow way is').toContain(
    'opponent: Entei fainted; sent in Salamence',
  );
});

/**
 * Entei's second read is slow, still under way when Salamence's fuller bar says it was sent in: Salamence's own read,
 * begun then, is back first. Entei's, back after it, is of the Pokémon before, and is dropped rather than name Entei,
 * with its CP, over Salamence until the next read.
 */
test('drops a read begun before a newcomer was sent in, rather than let it stand for the newcomer', async () => {
  const sentIn = 3500;
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: fixture('battle-crunch-entei'), lasts: { ms: sentIn, to: 'newcomer' } },
      newcomer: { frame: fixture('battle-crunch-salamence'), lasts: { ms: 4000, to: 'won' } },
    },
    'fight',
    (at) => (at < sentIn ? 1000 : OCR_MS),
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  const of = (species: string) => report.fights.filter(({ opponent }) => opponent.species === species);
  const newcomer = report.fights.filter(({ opponent }) => opponent.hp !== null && Math.round(opponent.hp * 100) === 43);
  const enteiCp = of('Entei')[0]?.opponent.cp;

  expect(enteiCp).toEqual(expect.any(Number));
  expect(of('Salamence').length).toBeGreaterThan(0);
  expect(new Set(newcomer.map(({ opponent }) => opponent.species))).toEqual(new Set([null, 'Salamence']));
  expect(newcomer.map(({ opponent }) => opponent.cp)).not.toContain(enteiCp);
  expect(report.events.filter((line) => line.startsWith('opponent: ') && !line.includes('shielded'))).toEqual([
    'opponent: Entei fainted; sent in Salamence',
  ]);
});

/**
 * A battle against Sneasel ends with its only read still under way, back once the menus are showing. It is of the
 * battle before, and is dropped rather than name Sneasel as the next battle's opponent, Entei, until Entei's own read.
 */
test('drops a read still under way as its battle ends, rather than carry it into the next', async () => {
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      sneasel: { frame: fixture('battle-deoxys'), lasts: { ms: 500, to: 'won' } },
      fight: { frame: fixture('battle-crunch-entei'), lasts: { ms: 4000, to: 'won' } },
    },
    'sneasel',
    (at) => (at < 500 ? 1000 : OCR_MS),
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 2 }, clock, report);

  const named = new Set(report.fights.map(({ opponent }) => opponent.species));

  expect(named).toContain('Entei');
  expect(named).not.toContain('Sneasel');
  expect(report.events.filter((line) => line.startsWith('opponent: ') && !line.includes('shielded'))).toEqual([]);
});

/**
 * Glaceon, with all three of the opponent's Poké Balls red, gives way to another species: with one gone grey, Salamence
 * after it fainted; with all three still red, Sneasel switched in. Entei giving way to Salamence's fuller bar is read
 * again at once, its name cleared for the newcomer's, and is still told as the one Salamence replaced.
 */
test.each([
  ['battle-latias', 'battle-crunch-salamence', 'opponent: Glaceon fainted; sent in Salamence'],
  ['battle-latias', 'battle-deoxys', 'opponent: switched to Sneasel'],
  ['battle-crunch-entei', 'battle-crunch-salamence', 'opponent: Entei fainted; sent in Salamence'],
])('tells the opponent fainting from its switching out, by its Poké Balls: %s to %s', async (before, after, said) => {
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: fixture(before), swipes: { count: 10, to: 'after' } },
      after: { frame: fixture(after), lasts: { ms: 4000, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(report.events.filter((line) => line.startsWith('opponent: ') && !line.includes('shielded'))).toEqual([said]);
  expect(report.fights.at(0)?.opponent.left).toBe(3);
});

/**
 * A Poké Ball of the opponent's goes grey while the read of who is out is still under way. Live, Garchomp fainted in
 * the 0.2s its name took to read, and Mewtwo, sent in after it, was told as switched to. The faint is of the Pokémon
 * that read names, whether it is the battle's first or was itself switched in.
 */
test.each([
  ['the first out', 0, ['opponent: Glaceon fainted; sent in Salamence']],
  ['one switched in', 5000, ['opponent: switched to Glaceon', 'opponent: Glaceon fainted; sent in Salamence']],
])('tells a faint that comes while the name is being read as that Pokémon’s: %s', async (_, sentIn, said) => {
  const glaceon = fixture('battle-latias');
  const greyed = painted(glaceon, [100, 76, 78], [0.825, 0.185, 0.86, 0.22]);
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      sneasel: { frame: fixture('battle-deoxys'), lasts: { ms: sentIn, to: 'fight' } },
      fight: { frame: glaceon, lasts: { ms: 2000, to: 'greyed' } },
      greyed: { frame: greyed, lasts: { ms: 4000, to: 'after' } },
      after: { frame: fixture('battle-crunch-salamence'), lasts: { ms: 4000, to: 'won' } },
    },
    sentIn > 0 ? 'sneasel' : 'fight',
    (at) => (at >= sentIn && at < sentIn + 2000 ? 1500 : OCR_MS),
  );
  const report = recorder();

  expect([glaceon, greyed].map((frame) => pokemonLeft(frame).opponent)).toEqual([3, 2]);

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(report.events.filter((line) => line.startsWith('opponent: ') && !line.includes('shielded'))).toEqual(said);
});

/**
 * The opponent switches Empoleon in for Mamoswine as we throw, to take Shadow Sneak: it faints to it, and Mamoswine
 * comes back in, its bar no fuller than as it left. In a recorded GBL battle Garchomp so stood in for Mega Mewtwo Y,
 * which was told as having fainted, and its next two fast moves counted as Garchomp's (#3818).
 */
test('tells a faint to our charged move as the Pokémon’s switched in to take it', async () => {
  const red = (image: Image) => painted(image, [200, 60, 60], FIRST_BALL, ...THEIR_BALLS);
  const greyed = (image: Image) => painted(red(image), [100, 76, 78], THEIR_BALLS[0] ?? []);
  const sneak = fixture('charged-shadow-sneak');
  const minigame = fixture('playing-minigame-giratina');
  const { phone, clock, visits } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: red(sneak), tap: { at: [0.499, 0.889], to: 'minigame' } },
      minigame: { frame: red(minigame), lasts: { ms: 8000, to: 'played' } },
      played: { frame: fixture('other-vs-fade'), lasts: { ms: 1000, to: 'fainted' } },
      fainted: { frame: greyed(minigame), lasts: { ms: 1000, to: 'back' } },
      back: { frame: greyed(sneak), lasts: { ms: 3000, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();
  let named = Infinity;

  await play(phone, { mode: ULTRA, count: 1 }, clock, {
    ...report,
    event: (...told) => {
      named = told[0] === 'Empoleon fainted; sent in Mamoswine' ? clock.now() : named;
      report.event(...told);
    },
  });

  expect(report.events.filter((line) => line.startsWith('opponent: '))).toEqual([
    'opponent: switched to Empoleon',
    'opponent: Empoleon fainted; sent in Mamoswine',
  ]);
  expect(named - (visits.find(({ scene }) => scene === 'back')?.at ?? NaN)).toBeLessThan(700);
});

/**
 * Mega Mewtwo Y with the start of its name hidden, which OCR reads as Mewtwo: ours as recorded against Candela, by a
 * streak of light, and the opponent's painted over. Neither has been switched out. Live, our energy went uncounted for
 * up to 12s, the card being of no Mewtwo.
 */
test.each([
  ['own', 'battle-pixel11', () => fixture('battle-pixel11-mega-clipped')],
  [
    'opponent',
    'battle-pixel8-mega-mewtwo-y',
    () => painted(fixture('battle-pixel8-mega-mewtwo-y'), [250, 249, 252], [267 / 360, 54 / 360, 293 / 360, 67 / 360]),
  ],
] as const)(
  'goes on taking a Mega for itself while the start of its name is hidden: %s',
  async (side, before, after) => {
    const { phone, clock } = scripted(
      {
        ...battleAndBack(),
        fight: { frame: fixture(before), swipes: { count: 10, to: 'hidden' } },
        hidden: { frame: after(), lasts: { ms: 6000, to: 'won' } },
      },
      'fight',
    );
    const report = recorder();

    expect((await readBattle(after(), DATA))[side]).toBe('Mewtwo');

    await play(phone, { mode: ULTRA, count: 1 }, clock, report);

    expect(new Set(report.fights.map((fight) => fight[side].species))).toEqual(new Set([null, 'Mega Mewtwo Y']));
    expect(report.events.filter((line) => line.includes('switched'))).toEqual([]);
  },
);

const MELMETAL = 'battle-pixel11-melmetal';
const FADING = 'playing-pixel11-fading-in';

/**
 * Melmetal throws, and the HUD, hidden through it, fades back in: on its first frames, as recorded, OCR reads Melmetal
 * as Mew. Live, Mew was taken to have been switched in, and fought for 3.2s.
 */
test('waits for the HUD to fade in before reading again who is out', async () => {
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: fixture(MELMETAL), lasts: { ms: 1500, to: 'hidden' } },
      hidden: { frame: fixture('other-two-bars'), lasts: { ms: 3000, to: 'fading' } },
      fading: { frame: fixture(FADING), lasts: { ms: 100, to: 'back' } },
      back: { frame: fixture(MELMETAL), lasts: { ms: 4000, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  expect((await readBattle(fixture(FADING), DATA)).opponent).toBe('Mew');

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(new Set(report.fights.map(({ opponent }) => opponent.species))).toEqual(new Set([null, 'Melmetal']));
  expect(report.events.filter((line) => line.includes('switched'))).toEqual([]);
});

/** With nobody named yet, the HUD is read as it fades in, and again once it has rather than `READ_MS` later. */
test('reads a newcomer as the HUD fades in, and again once it has', async () => {
  const names = [0, 60 / 360, 1, 95 / 360];
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: pasted(fixture(MELMETAL), fixture(FADING), names), lasts: { ms: 100, to: 'faded' } },
      faded: { frame: fixture(MELMETAL), lasts: { ms: 1500, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect([...new Set(report.fights.map(({ opponent }) => opponent.species))]).toEqual([null, 'Mew', 'Melmetal']);
});

/** Melmetal's bar is fuller than Salamence's, so only a Poké Ball of theirs gone grey tells that a newcomer is out. */
test('reads who was sent in after a faint as the HUD fades in, rather than wait for it to have', async () => {
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: fixture(MELMETAL), lasts: { ms: 1500, to: 'hidden' } },
      hidden: { frame: fixture('other-two-bars'), lasts: { ms: 3000, to: 'newcomer' } },
      newcomer: { frame: fixture('battle-crunch-salamence'), lasts: { ms: 400, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(report.events).toContain('opponent: Melmetal fainted; sent in Salamence');
});

/**
 * Sneasel, CP 1465, switches to Glaceon, whose CP is painted over so that no read finds it and whose bar, emptier than
 * Sneasel's, clears nothing. Live, Gengar went on at Charizard's CP 2285 for fifteen reads after the switch.
 */
test('reads a switched-in opponent’s CP afresh rather than keeping the one before’s', async () => {
  const glaceon = fixture('battle-latias');

  // The `CP` of `CP 2412`, from x 218, under the panel beside it: its digits are left, which the HUD is told from by
  // the text along it, and which match no CP without the letters before them.
  for (let y = 49; y < 69; y++) {
    const row = y * glaceon.width;

    for (let x = 216; x < 234; x++) {
      glaceon.data.copyWithin((row + x) * 4, (row + 214) * 4, (row + 215) * 4);
    }
  }

  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: fixture('battle-deoxys'), swipes: { count: 10, to: 'after' } },
      after: { frame: glaceon, lasts: { ms: 4000, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  const cps = (species: string) =>
    new Set(report.fights.filter(({ opponent }) => opponent.species === species).map(({ opponent }) => opponent.cp));

  expect(report.events).toContain('opponent: switched to Glaceon');
  expect(cps('Sneasel')).toEqual(new Set([1465]));
  expect(cps('Glaceon')).toEqual(new Set([null]));
});

/**
 * Sneasel's CP 1465 is read as 1665, a digit of it drawn over with the next, and cannot have changed while it is out:
 * live, Kyurem's 4386 read as 4286 stood for 15.3s. The reads begin at 0s, 0.5s, 3.5s and 6.5s.
 */
test.each([
  ['after it was read right, twice over', ['right', 5000], ['misread', 5500], [null, 1465]],
  ['first, until it is read right', ['misread', 400], ['right', 5000], [null, 1665, 1465]],
] as const)('goes by the CP read most for the opponent out: misread %s', async (_, [first, ms], [then, lasts], cps) => {
  const frames = { right: fixture('battle-deoxys'), misread: fixture('battle-deoxys') };
  const { data, width } = frames.misread;

  for (let y = 53; y < 67; y++) {
    data.copyWithin((y * width + 242) * 4, (y * width + 248) * 4, (y * width + 254) * 4);
  }

  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: frames[first], lasts: { ms, to: 'after' } },
      after: { frame: frames[then], lasts: { ms: lasts, to: 'won' } },
    },
    'fight',
  );
  const report = recorder();

  expect((await readBattle(frames.misread, DATA)).opponentCp).toBe(1665);

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect([...new Set(report.fights.map(({ opponent }) => opponent.cp))]).toEqual(cps);
});

/**
 * The opponent switches Glaceon out for Golem, its three Poké Balls still red, with no type icons to read its form by:
 * either Golem it could be, and a Kantonian one's Earthquake threatens the Pokémon we have out. Latias, second of the
 * party and so the bench's top card, is safe from either Golem's moves, and its Aura Sphere hits both super
 * effectively: it is switched in once Golem has flown in. Golem's first frame follows a stretch of `other`, so is read
 * at once, its last read being `READ_MS` ago; and it flies in for `flying` milliseconds after, taking no tap meanwhile,
 * which a tap through it, bench or throw, shows as one of `flying`'s. Taken where the next read, naming neither Gengar
 * nor Latias, finds our CP changed. Flying in for longer than the run waits, the tap is dropped, which the next read
 * shows by the HUD naming Gengar still, its `CP` painted out so that its CP goes unread, as Palkia's did live: no
 * switch of ours having started the switch timer, it is told as dropped and tapped again. Zeraora's icon stands for
 * Gengar on the party screen, so that it is Gengar, Latias and Gyarados.
 */
test.each([
  ['taken', 1500, [], []],
  [
    'dropped by a longer flight',
    3000,
    ['flying'],
    [
      'own: Latias not sent in: taken as dropped, no switch of ours in the last 45s',
      "own: switching to Latias against Golem: Gengar is hit super effectively; Aura Sphere is, and nothing of Golem's is",
    ],
  ],
])('switches to a counter once the opponent switched in has flown in: %s', async (_, flying, dropped, told) => {
  const bench: Point = [0.903, 0.608];
  const icons = withSpecies({ Zeraora: 'Gengar' });
  const golem = painted(fixture('battle-gengar-label-short'), [244, 249, 251], [0.27, 0.148, 0.315, 0.185]);
  const { phone, clock, taps } = scripted(
    {
      ...battleAndBack(),
      party: { frame: fixture('menu-party-full'), tap: { at: [0.5, 0.87], to: 'loading' } },
      loading: { frame: fixture('other-vs-fade'), lasts: { ms: 4000, to: 'glaceon' } },
      glaceon: { frame: fixture('battle-latias'), swipes: { count: 10, to: 'coming' } },
      coming: { frame: fixture('other-vs-fade'), lasts: { ms: 3200, to: 'flying' } },
      flying: { frame: golem, lasts: { ms: flying, to: 'golem' } },
      golem: { frame: golem, tap: { at: bench, to: 'after' }, lasts: { ms: 6000, to: 'won' } },
      after: { frame: fixture('battle-crunch-entei'), lasts: { ms: 6000, to: 'won' } },
    },
    'party',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, icons, typeIcons: {}, count: 1 }, clock, report);

  const switching = report.events.filter((line) => line.startsWith('own: switching') || line.includes('not sent in'));

  expect(taps.filter((scene) => scene === 'flying' || scene === 'golem')).toEqual([...dropped, 'golem']);
  expect(switching).toEqual([
    "own: switching to Latias against Golem: Gengar is hit super effectively; Aura Sphere is, and nothing of Golem's is",
    ...told,
  ]);
});

const ZERAORA =
  "own: switching to Zeraora against Glaceon: Latias is hit super effectively; Dynamic Punch is, and nothing of Glaceon's is";
const DROPPED = 'own: Zeraora not sent in: taken as dropped, no switch of ours in the last 45s';

/**
 * Latias switched in against Golem as above, Entei comes in for `entei` milliseconds, Latias's Psychic read against it,
 * and then Glaceon, its moves super effective against Latias: Zeraora, whose Dynamic Punch is against Glaceon, counters
 * it. Within `TIMER_MS` of Latias's switch nothing is tapped. After it, Zeraora is, once Glaceon has flown in.
 * Glaceon's frame names no species of ours, only CP 2458, so the next read judges the tap by that CP, unchanged: the
 * tap was dropped, and is tapped once more; dropped again, it is left.
 */
test.each([
  ['running', 10_000, []],
  ['run out', 50_000, [ZERAORA, DROPPED, ZERAORA, DROPPED]],
])('answers a switch with a counter only after our own switch timer, here %s', async (_, entei, told) => {
  const bench: Point = [0.903, 0.608];
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      party: { frame: fixture('menu-party-full'), tap: { at: [0.5, 0.87], to: 'loading' } },
      loading: { frame: fixture('other-vs-fade'), lasts: { ms: 4000, to: 'glaceon' } },
      glaceon: { frame: fixture('battle-latias'), swipes: { count: 10, to: 'golem' } },
      golem: { frame: fixture('battle-gengar-label-short'), tap: { at: bench, to: 'entei' } },
      entei: { frame: fixture('battle-night'), lasts: { ms: entei, to: 'back' } },
      back: { frame: fixture('battle-latias'), lasts: { ms: 9000, to: 'won' } },
    },
    'party',
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, typeIcons: {}, count: 1 }, clock, report);

  expect(
    report.events.filter((line) => line.startsWith('own: Zeraora') || line.startsWith('own: switching to Zeraora')),
  ).toEqual(told);
});

/**
 * Charizard against Quaquaval as in `run-shields.test.mts`, its banner after the prompt's, with every line of OCR the
 * banner is read by failing. A banner not read is told and tried again on the next look, the battle going on to its
 * win: stuck reading, it would be told once.
 */
test('goes on past a banner that fails to read, and looks for it again', async () => {
  const { phone, clock } = scripted(
    {
      ...battleAndBack(),
      fight: { frame: fixture('battle-one-shield'), swipes: { count: 10, to: 'prompt' } },
      prompt: { frame: fixture('shield-low'), lasts: { ms: 3000, to: 'banner' } },
      banner: { frame: fixture('playing-banner-quaquaval'), lasts: { ms: 2000, to: 'won' } },
    },
    'fight',
    () => OCR_MS,
    0,
    (psm, _, { width }) => psm === 7 && width > 100,
  );
  const report = recorder();

  await play(phone, { mode: ULTRA, count: 1 }, clock, report);

  expect(report.events.filter((line) => line === 'run: banner not read: OCR failed').length).toBeGreaterThan(1);
  expect(report.events.filter((line) => line.includes(' has '))).toEqual([]);
});

// Every read of the HUD's names failing while the fight is on ends the run with the failure, rather than fighting on
// blind.
test('ends the run where the HUD cannot be read', async () => {
  const { phone, clock } = scripted(
    battleAndBack(),
    'fight',
    () => OCR_MS,
    0,
    (psm, scene) => psm === 11 && scene === 'fight',
  );

  await expect(play(phone, { mode: ULTRA, count: 1 }, clock, recorder())).rejects.toThrow('OCR failed');
});

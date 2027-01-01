/**
 * The menus between battles read and acted on, without a battle: off committed screenshots, through a phone that
 * answers each screenshot with one screen and records what is done to it, on a clock that moves only when told to or
 * when the reader waits. Tesseract reads the screens, as for `menus.test.mts`.
 */

import { setTimeout } from 'node:timers/promises';
import { afterAll, expect, test } from 'vitest';
import type { Point } from '../../core/layout.mts';
import type { Image } from '../../core/png.mts';
import { useWasmEngine } from '../../core/node/test-wasm.mts';
import { MENU_AFTER_MS, MenuReader, type Read } from './menu-reader.mts';
import type { Menu, Mode } from './menus.mts';
import { cardAt } from './party.mts';
import type { PartyMemory, Remembered } from './party-memory.mts';
import type { Phone } from './phone.mts';
import type { Options } from './run.mts';
import { DATA } from '../../testing/game-master.mts';
import { fixture } from './node/test-fixture.mts';
import { ICONS } from './node/test-fixtures.mts';
import { painted } from './node/test-run.mts';

afterAll(useWasmEngine());

const TRAINING: Mode = { mode: 'training', leader: 'blanche', league: 'ultra' };
const GBL: Mode = { mode: 'gbl', league: 'ultra' };

/**
 * A reader in `mode` of a phone whose every screenshot is `screen`, loading a league's meta by `metaOf` and going by
 * what `memory` has of the party, and what it was told and did: the events it told, each tap and swipe, how many
 * screenshots it took and how often it told of progress. `lost` is what the run answers when asked whether it is lost,
 * and `time` the clock, which moves only as the reader waits or a test moves it.
 */
function readerOf(screen: Image, mode: Mode = TRAINING, metaOf?: Options['metaOf'], memory?: PartyMemory) {
  const told = {
    events: [] as string[],
    taps: [] as Point[],
    swipes: [] as Point[][],
    screenshots: 0,
    progress: 0,
    lost: false,
    time: 0,
  };
  const phone: Phone = {
    frame: () => screen,
    screenshot: () => {
      told.screenshots++;
      return Promise.resolve(screen);
    },
    tap: (at) => {
      told.taps.push(at);
      return Promise.resolve();
    },
    swipe: (from, to) => {
      told.swipes.push([from, to]);
      return Promise.resolve();
    },
    hold: () => Promise.resolve(screen),
    search: () => Promise.resolve(),
    views: () => Promise.resolve(''),
  };
  const clock = {
    now: () => told.time,
    sleep: (ms: number) => {
      told.time += ms;
      return Promise.resolve();
    },
  };
  const reader = new MenuReader(
    phone,
    clock,
    { mode, data: DATA, icons: ICONS, metaOf, memory },
    (line, _, why) => told.events.push(why ? `${line}: ${why}` : line),
    { progress: () => told.progress++, lost: () => told.lost },
  );

  return { reader, told };
}

/**
 * What `poll` answers once the read it began beside the loop is back. It waits as long as the read takes, which is
 * under load as long as the suite's `testTimeout` lets it, rather than a budget of its own.
 */
async function polled(reader: MenuReader, battling: boolean, battles: number): Promise<Read> {
  for (;;) {
    const read = reader.poll(battling, battles);

    if (read) {
      return read;
    }

    await setTimeout(10);
  }
}

/** `menu` as `act` is handed it, off `screen`, read with no battle before it. */
const reading = (screen: Image, menu: Menu): Read => ({ screenshot: screen, menu, ended: false, outcome: undefined });

test('screenshots a screen only once it has shown no battle for `MENU_AFTER_MS`', async () => {
  const { reader, told } = readerOf(fixture('menu-result'));

  expect(reader.poll(true, 0)).toBe(undefined);
  told.time = MENU_AFTER_MS - 1;
  expect(reader.poll(true, 0)).toBe(undefined);
  expect(told.screenshots).toBe(0);
  expect(reader.screen).toBe('other');

  told.time = MENU_AFTER_MS;

  expect(await polled(reader, true, 0)).toMatchObject({ menu: { screen: 'result' }, ended: true, outcome: 'won' });
  expect(reader.screen).toBe('result');
});

test('drops a read under way once the battle is back, and waits afresh', async () => {
  const { reader, told } = readerOf(fixture('menu-result'));

  reader.poll(true, 0);
  told.time = MENU_AFTER_MS;
  reader.poll(true, 0);
  reader.leave();

  expect(reader.poll(true, 0), 'waiting from when the battle was back').toBe(undefined);

  told.time = 2 * MENU_AFTER_MS;
  await polled(reader, true, 0);

  expect(told.screenshots, 'the read begun before the battle came back never answered').toBe(2);
});

// The demo clip's frame of its result with the ✓ drawn and the verdict not yet: passed over once, then counted unread.
test('passes over a result whose verdict is fading in, once', async () => {
  const { reader, told } = readerOf(fixture('menu-result-fading'));

  reader.poll(true, 0);
  told.time = MENU_AFTER_MS;

  expect((await polled(reader, true, 0)).menu).toEqual({ screen: 'unknown' });
  expect(await polled(reader, true, 0)).toMatchObject({ menu: { screen: 'result' }, ended: true, outcome: undefined });
});

test("leaves GO Battle League's map alone once a battle has been played", async () => {
  const map = readerOf(fixture('menu-map'), GBL);

  map.reader.poll(false, 0);
  map.told.time = MENU_AFTER_MS;
  expect((await polled(map.reader, false, 0)).menu.screen).toBe('map');

  const after = readerOf(fixture('menu-map'), GBL);

  after.reader.poll(false, 1);
  after.told.time = MENU_AFTER_MS;
  expect((await polled(after.reader, false, 1)).menu).toEqual({ screen: 'unknown' });
});

test('taps a menu as progress, and waits for the next screen to settle', async () => {
  const { reader, told } = readerOf(fixture('menu-main'));

  expect(await reader.act(reading(fixture('menu-main'), { screen: 'main', tap: [0.5, 0.5] }))).toBe('acted');
  expect(told).toMatchObject({ taps: [[0.5, 0.5]], progress: 1, time: 1_500, events: ['main: tap'] });
});

test('scrolls the Battle tab without counting it as progress, unless the run is lost', async () => {
  const { reader, told } = readerOf(fixture('menu-battle-league'));
  const swipe: [Point, Point] = [
    [0.5, 0.75],
    [0.5, 0.35],
  ];
  const scroll = reading(fixture('menu-battle-league'), { screen: 'battle-tab', swipe });

  expect(await reader.act(scroll)).toBe('acted');
  expect(told).toMatchObject({ swipes: [swipe], progress: 0 });

  told.lost = true;
  expect(await reader.act(scroll)).toBe('lost');
  expect(told.swipes).toHaveLength(1);
});

test("stops for GO Battle League's reward only once BATTLE reads greyed out twice in a row", async () => {
  const { reader, told } = readerOf(fixture('menu-gbl-collect'), GBL);
  const collect = reading(fixture('menu-gbl-collect'), { screen: 'no-battle' });
  const matchmaking = reading(fixture('menu-gbl-matchmaking'), { screen: 'matchmaking' });

  expect(await reader.act(collect)).toBe('acted');
  expect(await reader.act(matchmaking), 'matchmaking is progress').toBe('acted');
  expect(told.progress).toBe(1);
  expect(await reader.act(collect), 'not twice in a row').toBe('acted');
  expect(await reader.act(collect)).toBe('reward');
  expect(told.events).toEqual(['no-battle: a reward to collect']);
});

// No selection screen opens on this phone, so the first card goes unread and the party screen is read again; that
// card, and the two after it that the reading never reached, are not tried a second time.
test("tries a party's cards on the selection screen once, and taps USE THIS PARTY the next time round", async () => {
  const party = fixture('menu-party');
  const { reader, told } = readerOf(party);
  const menu = reading(party, { screen: 'party', tap: [0.5, 0.87], cps: [2490, 2470, 2450] });

  expect(await reader.act(menu)).toBe(undefined);
  expect(told.taps).toEqual([cardAt(0, party)]);
  expect(told.events.at(-1)).toBe('card 1 unread: the selection screen did not open');

  expect(await reader.act(menu)).toBe('acted');
  expect(told.taps).toEqual([cardAt(0, party), [0.5, 0.87]]);
  expect(reader.party.map(({ cp }) => cp)).toEqual([2490, 2470, 2450]);
});

// A party whose third card goes unread twice and is then read twice, a battle, and the same party for the next one.
test('tells the party once until it reads otherwise, and again for the next battle', async () => {
  const party = fixture('menu-party');
  const unread = painted(party, [255, 255, 255], [0.67, 1.455, 0.86, 1.65]);
  const { reader, told } = readerOf(party);
  const read = (screen: Image) =>
    reader.act(reading(screen, { screen: 'party', tap: [0.5, 0.87], cps: [2458, 2336, 2392] }));

  await read(unread);
  await read(unread);
  await read(party);
  await read(party);
  reader.leave();
  await read(party);

  expect(told.events.filter((line) => /^party: (?!tap)/.test(line))).toEqual([
    'party: Latias, Mamoswine, ?',
    'party: Latias, Mamoswine, Giratina',
    'party: Latias, Mamoswine, Giratina',
  ]);
});

test('tells which party is in front of the carousel once while it stays there', async () => {
  const party = fixture('menu-pixel8-party-gbl');
  const { reader, told } = readerOf(party, { ...GBL, party: 'GBL' });
  const menu = reading(party, { screen: 'party', tap: [0.5, 0.87], cps: [2500, 2493, 2492], title: 'gbl' });

  await reader.act(menu);
  await reader.act(menu);

  expect(told.events.filter((line) => line.includes('in front'))).toEqual(['party: gbl in front, looking for GBL']);
});

/** The Master League fixture's party as remembered, each card with moves of its own. */
const REMEMBERED: Remembered = [
  ['Palkia', 4673, 'Dragon Breath', ['Spacial Rend', 'Aqua Tail']] as const,
  ['Metagross', 3986, 'Bullet Punch', ['Meteor Mash', 'Earthquake']] as const,
  ['Xerneas', 4275, 'Geomancy', ['Moonblast', 'Close Combat']] as const,
].map(([species, cp, fast, charged]) => ({
  species,
  cp,
  card: { species, cp, moves: { fast, charged: [...charged] } },
}));

/** `act` on the Master League fixture's party screen, reading `cps`, by a reader that remembers `known` of it. */
async function remembering(known: Remembered, cps: (number | null)[]) {
  const party = fixture('menu-pixel8-party-master');
  const kept: Remembered[] = [];
  const { reader, told } = readerOf(party, GBL, undefined, { known, keep: (cards) => kept.push(cards) });

  await reader.act(reading(party, { screen: 'party', tap: [0.5, 0.87], cps }));

  return { party, kept, taps: told.taps, read: reader.party };
}

test('goes by the party remembered, a CP unread matching any, and only taps USE THIS PARTY', async () => {
  const { kept, taps, read } = await remembering(REMEMBERED, [4673, null, 4275]);

  expect(taps).toEqual([[0.5, 0.87]]);
  expect(read).toEqual(REMEMBERED.map((one) => one?.card));
  expect(kept, 'nothing new to keep').toEqual([]);
});

// Metagross powered up, and then Metagross's place taken by another: its card alone is tapped, for a selection screen
// that never opens, so what was remembered of it is left as it was.
test.each([
  ['CP', REMEMBERED, [4673, 4001, 4275]],
  [
    'species',
    REMEMBERED.map((one) => one && { ...one, species: one.species === 'Metagross' ? 'Mewtwo' : one.species }),
    [4673, 3986, 4275],
  ],
])('reads again a card remembered under another %s', async (_, known, cps) => {
  const { party, kept, taps } = await remembering(known, cps);

  expect(taps).toEqual([cardAt(1, party)]);
  expect(kept).toEqual([known]);
});

// The cap is the meta's until GO Battle League's party screen states its own. The same card tapped again is not loaded
// again, and a league PvPoke ranks no meta for leaves none in force.
test('takes up the meta of the league card tapped, once for each title', async () => {
  const loaded: string[] = [];
  const ultra = { cup: 'all', cap: 2500, movesets: new Map() };

  const metaOf = (title: string) => {
    loaded.push(title);
    return Promise.resolve(title === 'ultra league' ? ultra : null);
  };

  const { reader, told } = readerOf(fixture('menu-gbl-league'), GBL, metaOf);
  const league = (title: string) => reading(fixture('menu-gbl-league'), { screen: 'league', tap: [0.5, 0.5], title });

  expect(await reader.act(league('ultra league'))).toBe('acted');
  expect(await reader.act(league('ultra league'))).toBe('acted');
  expect(reader.meta).toBe(ultra);
  expect(reader.cap).toBe(2500);

  expect(await reader.act(league('master league: mega'))).toBe('acted');
  expect(reader.meta).toBe(null);
  expect(reader.cap).toBe(undefined);
  expect(loaded).toEqual(['ultra league', 'master league: mega']);
  expect(told.events.filter((line) => line.startsWith("opponents' moves"))).toEqual([
    "opponents' moves as PvPoke ranks all at 2500 CP: 0 species",
  ]);
});

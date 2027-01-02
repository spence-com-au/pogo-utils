/**
 * The plan the Default strategy makes of an export, from Pokémon as PGSharp writes them through the converter the site
 * reads them with. What a Pokémon is worth and which are meta-relevant are the tests' own to say.
 */

import { expect, test } from 'vitest';

import { defaultStrategy, type Inputs, type Plan } from './default-strategy.js';
import { MADE_FORMS } from './made-forms.js';
import { DEFAULTS, type Settings } from './settings.js';
import { DEMO_STATS } from '../generated.js';
import { isUnknown } from '../search/results.js';
import { NOW, SNAPSHOT } from '../testing/export.js';
import { fixture } from '../testing/fixture.mts';
import { DATA } from '../testing/game-master.mts';
import { parseSnapshot, rowsOf, type Display, type Mon, type Row, type Snapshot } from '../inventory/snapshot.mts';

const DAY = 24 * 60 * 60 * 1000;
const PERFECT = { individualAttack: 15, individualDefense: 15, individualStamina: 15 };
const THREE_STAR = { individualAttack: 14, individualDefense: 15, individualStamina: 15 };

/** Two CP multipliers, those of levels 20 and 50. */
const LEVEL_20 = 0.5974;
const LEVEL_50 = 0.84029999;

/** A background and a costume the game data has a name for. */
const CARD = Number(Object.keys(DATA.backgroundNames)[0]);
const COSTUME = 'PikachuGofest2026CapRed';
const CARDED: Held = { display: { locationCard: { locationCard: CARD } } };

/** A Pokémon as a test gives it: a plain Pidgey caught long ago, but for what it says, with its tags by name. */
type Held = Partial<Omit<Mon, 'pokemonDisplay'>> & { display?: Partial<Display>; tags?: readonly string[] };

const [FIRST] = SNAPSHOT.pokemons;

/** The export holding these Pokémon, each called by its place, `a`, `b` and so on, unless it has an id. */
function exportOf(held: readonly Held[]): Snapshot {
  const names = [...new Set(held.flatMap(({ tags = [] }) => tags))].filter((tag) => tag !== 'Remote Trade');

  const pokemons = held.map(({ display, tags = [], ...mon }, at) => {
    if (!FIRST?.pokemonDisplay) {
      throw new Error('the fixture starts with no Pokémon');
    }

    return {
      ...FIRST,
      id: 'abcdefghij'.charAt(at),
      pokemonId: 16,
      nickname: '',
      favorite: false,
      individualAttack: 1,
      individualDefense: 2,
      individualStamina: 3,
      cpMultiplier: LEVEL_20,
      additionalCpMultiplier: 0,
      creationTimeMs: NOW - 1000 * DAY + at,
      tradedTimeMs: 0,
      markedRemoteTradable: tags.includes('Remote Trade'),
      pokemonTagIds: tags.filter((tag) => tag !== 'Remote Trade').map((tag) => String(names.indexOf(tag))),
      ...mon,
      pokemonDisplay: {
        ...FIRST.pokemonDisplay,
        formName: 'PidgeyNormal',
        costume: 0,
        shiny: false,
        pokemonBadge: 0,
        alignment: 0,
        breadModeEnum: 0,
        locationCard: null,
        ...display,
      },
    };
  });

  return { ...SNAPSHOT, pokemons, tags: names.map((name, id) => ({ id: String(id), name })) };
}

/** The plan with each Pokémon by its id, and what is empty left out. */
function read(made: Plan) {
  const ids = (rows: readonly Row[]) => rows.map(({ id }) => id).join('');

  const said = {
    ...made,
    remove: Object.fromEntries(made.remove.map(({ tag, rows }) => [tag, ids(rows)])),
    add: Object.fromEntries(made.add.map(({ tag, rows }) => [tag, ids(rows)])),
    favourite: ids(made.favourite),
    unfavourite: ids(made.unfavourite),
    name: ids(made.name),
    sparePerfect: ids(made.sparePerfect),
    unvalued: ids(made.unvalued),
    tooNew: ids(made.tooNew.map(({ row }) => row)),
    transfer: ids(made.transfer),
    leftAlone: ids(made.leftAlone),
    unknown: ids(made.unknown),
  };

  return Object.fromEntries(Object.entries(said).filter(([, value]) => Object.keys(value).length > 0));
}

type Asked = Partial<Pick<Inputs, 'tradeValue' | 'isMeta' | 'settings'>>;

const planOf = (snapshot: Snapshot, { settings = DEFAULTS, ...asked }: Asked = {}) =>
  defaultStrategy({
    rows: rowsOf(snapshot, DATA),
    tags: snapshot.tags.map(({ name }) => name),
    settings,
    now: NOW,
    tradeValue: () => null,
    isMeta: () => false,
    ...asked,
  });

const plan = (held: readonly Held[], asked?: Asked) => read(planOf(exportOf(held), asked));

/** The default settings but for some of the tags. */
const tagged = (tags: Partial<Settings['tags']>): Settings => ({ ...DEFAULTS, tags: { ...DEFAULTS.tags, ...tags } });

const shiny = (held: Held = {}): Held => ({ ...held, display: { ...held.display, shiny: true } });

test('a Pokémon gets the tag of every rule it fits, and is made a favourite once', () => {
  const everything: Held = {
    ...PERFECT,
    cpMultiplier: LEVEL_50,
    display: { shiny: true, pokemonBadge: 1, locationCard: { locationCard: CARD }, alignment: 2, breadModeEnum: 1 },
  };

  expect(plan([everything])).toEqual({
    create: ['Hundo', 'Living Shiny', 'Living Background', 'Max Level', 'Best Buddy', 'Purified', 'Dynamax'],
    add: {
      'Hundo': 'a',
      'Living Shiny': 'a',
      'Living Background': 'a',
      'Max Level': 'a',
      'Best Buddy': 'a',
      'Purified': 'a',
      'Dynamax': 'a',
    },
    favourite: 'a',
  });
});

test('a tag that says only what a Pokémon is keeps it from neither trade nor transfer', () => {
  const held: Held[] = [{ display: { alignment: 1 } }, { display: { breadModeEnum: 2 } }];
  const labels = { Shadow: 'a', Gigantamax: 'b' };

  expect(plan(held)).toEqual({ create: ['Shadow', 'Gigantamax'], add: labels, transfer: 'ab' });

  // No trade takes a Shadow, whatever it is worth, and the game makes the Remote Trade tag itself.
  expect(plan(held, { tradeValue: () => 'low' })).toEqual({
    create: ['Shadow', 'Gigantamax'],
    add: { ...labels, 'Remote Trade': 'b' },
    transfer: 'a',
  });
});

test('the best shiny is a plain one, then the one with the best IVs, level, tag and age', () => {
  const best = (...held: Held[]) => (plan(held.map(shiny)) as { add: Record<string, string> }).add['Living Shiny'];

  expect(best({ ...PERFECT, display: { locationCard: { locationCard: CARD } } }, {})).toBe('b');
  expect(best({ cpMultiplier: LEVEL_50 }, THREE_STAR)).toBe('b');
  expect(best({}, { cpMultiplier: LEVEL_50 })).toBe('b');
  expect(best({}, {})).toBe('a');

  // The one with the tag keeps it over an older one as good, and there is nothing to add.
  expect(plan([shiny(), shiny({ tags: ['Living Shiny'], favorite: true })])).toEqual({ unvalued: 'a' });
});

test('each form has a best of its own, as the Pokédex divides a species', () => {
  const held = [
    { pokemonId: 105, display: { formName: 'MarowakNormal' } },
    { pokemonId: 105, display: { formName: 'MarowakAlola' } },
    { pokemonId: 201, display: { formName: 'UnownR' } },
    { pokemonId: 201, display: { formName: 'UnownS' } },
  ];

  expect(plan(held.map(shiny))).toMatchObject({ add: { 'Living Shiny': 'abcd' } });
});

test('one whose form the export leaves open stands in for no other species', () => {
  const held = [
    { pokemonId: 201, display: { formName: 'Unset' } },
    { pokemonId: 550, display: { formName: 'BasculinUnset' } },
  ];

  expect(plan(held.map(shiny))).toMatchObject({ add: { 'Living Shiny': 'ab' } });
});

test('each costume and each background has a best, a shiny one before any other', () => {
  const worn = { pokemonId: 25, display: { formName: COSTUME } };
  const cap = { pokemonId: 25, display: { formName: 'PikachuGofest2026CapBlue' } };
  const other = { display: { locationCard: { locationCard: Number(Object.keys(DATA.backgroundNames)[1]) } } };

  expect(plan([{ ...worn, ...PERFECT, tags: ['Mine'] }, shiny(worn), cap])).toMatchObject({
    add: { 'Living Costume': 'bc' },
  });
  expect(plan([{ ...CARDED, ...PERFECT, tags: ['Mine'] }, shiny(CARDED), other])).toMatchObject({
    add: { 'Living Background': 'bc' },
  });
});

test('a better catch takes the tag and the favourite from the last, and no other tag is touched', () => {
  const last = shiny({ tags: ['Living Shiny', 'Beach'], favorite: true });

  expect(plan([last, shiny(PERFECT)])).toEqual({
    create: ['Hundo'],
    remove: { 'Living Shiny': 'a' },
    add: { 'Hundo': 'b', 'Living Shiny': 'b' },
    favourite: 'b',
    unfavourite: 'a',
  });
});

test('a favourite of the reader’s own stays one, and so does one another rule keeps', () => {
  const held = [
    shiny({ ...PERFECT, tags: ['Hundo', 'Living Shiny'], favorite: true }),
    { favorite: true },
    { tags: ['Living Shiny'], display: { pokemonBadge: 1 }, favorite: true },
    { tags: ['Remote Trade'], favorite: true },
  ];

  // The last had no tag that makes a favourite, so losing the trade tag leaves it one.
  expect(plan(held)).toEqual({
    create: ['Best Buddy'],
    remove: { 'Living Shiny': 'c', 'Remote Trade': 'd' },
    add: { 'Best Buddy': 'c' },
  });
});

test('one that is to lose its favourite is listed for transfer at once, as it would be by the next export', () => {
  expect(plan([{ tags: ['Best Buddy'], favorite: true }])).toEqual({
    remove: { 'Best Buddy': 'a' },
    unfavourite: 'a',
    transfer: 'a',
  });
});

test('a Best Buddy’s boost makes no level 50', () => {
  // `rowsOf` takes the boost off where the export says what the level is without it.
  const boosted = {
    cpMultiplier: LEVEL_50,
    preBoostedCp: 10,
    preBoostedAdditionalCpMultiplier: (DATA.cpm.find(([level]) => level === 49)?.[1] ?? 0) - LEVEL_50,
    display: { pokemonBadge: 1 },
  };

  expect(plan([boosted])).toMatchObject({ add: { 'Best Buddy': 'a' } });
  expect(plan([boosted])).not.toHaveProperty('add.Max Level');
});

test('a reserved Pokémon is asked for a name and nothing else, and stands in nobody’s way', () => {
  const held = [
    shiny({ ...PERFECT, tags: ['Reserved'] }),
    shiny({ ...PERFECT, tags: ['Reserved', 'Remote Trade'], nickname: 'Trainer' }),
    shiny(),
  ];

  expect(plan(held)).toEqual({
    create: ['Living Shiny'],
    add: { 'Living Shiny': 'c' },
    favourite: 'c',
    name: 'a',
  });
});

test('as many of a variant are kept for trade as its value says, tagged ones first and then the oldest', () => {
  const held = [{}, {}, { tags: ['Remote Trade'] }, {}, { tags: ['Remote Trade'] }];

  expect(plan(held, { tradeValue: () => 'medium' })).toEqual({ add: { 'Remote Trade': 'a' }, transfer: 'bd' });
  expect(plan(held, { tradeValue: () => 'low' })).toEqual({ remove: { 'Remote Trade': 'e' }, transfer: 'abde' });
});

test('each trade variant is counted apart, and copies of one by what each is worth', () => {
  const settings = tagged({ livingShiny: '', livingCostume: '', livingBackground: '' });
  const pikachu = (display: Partial<Display>): Held => ({
    pokemonId: 25,
    display: { formName: 'PikachuNormal', ...display },
  });

  const variants = [
    {},
    { shiny: true },
    { formName: COSTUME },
    { formName: 'PikachuGofest2026CapBlue' },
    CARDED.display ?? {},
    { breadModeEnum: 1 },
  ].map(pikachu);

  expect(plan(variants, { settings, tradeValue: () => 'low' })).toMatchObject({ add: { 'Remote Trade': 'abcdef' } });

  expect(
    plan([{}, {}, { nickname: 'Dear' }], { tradeValue: ({ nickname }) => (nickname === 'Dear' ? 'high' : 'low') }),
  ).toEqual({ add: { 'Remote Trade': 'ac' }, transfer: 'b' });
});

test('one caught in the last 30 days holds a place only where older ones leave it', () => {
  const young = (days: number): Held => ({ creationTimeMs: NOW - days * DAY });
  const held = [young(29), {}, young(10), young(30)];

  expect(plan(held, { tradeValue: () => 'medium' })).toEqual({
    add: { 'Remote Trade': 'bd' },
    tooNew: 'a',
    transfer: 'c',
  });

  // The game took the tag already, whatever the time by the reader's clock.
  expect(plan([{ ...young(29), tags: ['Remote Trade'] }], { tradeValue: () => 'low' })).toEqual({});

  expect(planOf(exportOf([young(29)]), { tradeValue: () => 'low' }).tooNew.map(({ from }) => from)).toEqual([
    NOW + DAY,
  ]);
});

test('a favourite of the reader’s own is kept from trade and transfer, as a tag of theirs keeps one', () => {
  for (const own of [{ favorite: true }, { tags: ['Mine'] }] satisfies Held[]) {
    const young = { ...own, creationTimeMs: NOW - DAY };
    const offered = { ...own, tags: [...(own.tags ?? []), 'Remote Trade'] };

    expect(plan([own, {}, {}], { tradeValue: () => 'low' })).toEqual({ add: { 'Remote Trade': 'b' }, transfer: 'c' });
    expect(plan([offered, {}], { tradeValue: () => 'low' })).toEqual({
      remove: { 'Remote Trade': 'a' },
      add: { 'Remote Trade': 'b' },
    });
    expect(plan([young], { tradeValue: () => 'low' })).toEqual({});
    expect(plan([own, {}])).toEqual({ transfer: 'b' });
  }
});

test('a favourite that a rule made keeps a Pokémon no longer than the rule does', () => {
  const first = exportOf([{ tags: ['Best Buddy'], favorite: true }, {}]);
  const made = planOf(first, { tradeValue: () => 'low' });

  expect(read(made)).toEqual({
    remove: { 'Best Buddy': 'a' },
    add: { 'Remote Trade': 'a' },
    unfavourite: 'a',
    transfer: 'b',
  });
  expect(read(planOf(applied(first, made), { tradeValue: () => 'low' }))).toEqual({ transfer: 'b' });
});

test('no trade is asked of a Pokémon that a Remote Trade never takes', () => {
  const held: Held[] = [
    { tradedTimeMs: NOW - DAY },
    { pokemonId: 151, display: { formName: 'MewNormal' } },
    { pokemonId: 718, display: { formName: 'ZygardeTenPercent' } },
    { pokemonId: 646, display: { formName: 'KyuremBlack' } },
    { pokemonId: 888, display: { formName: 'ZacianCrownedSword' } },
    { pokemonId: 646, display: { formName: 'KyuremNormal' } },
  ];

  // The ones left are rare, and a trade value means nothing for them, so they are left alone.
  expect(plan(held, { tradeValue: () => 'high' })).toEqual({
    add: { 'Remote Trade': 'f' },
    transfer: 'a',
    leftAlone: 'bcde',
  });
});

test('a rare Pokémon that nothing values is asked about, never listed for transfer', () => {
  const held: Held[] = [
    shiny({ ...THREE_STAR }),
    shiny(),
    { pokemonId: 144, display: { formName: 'ArticunoNormal' } },
    { pokemonId: 793, display: { formName: 'NihilegoNormal' } },
    {},
    { ...CARDED, ...THREE_STAR },
    CARDED,
  ];

  expect(plan(held)).toMatchObject({ add: { 'Living Shiny': 'a' }, unvalued: 'bcdg', transfer: 'e' });
});

test('a meta-relevant Pokémon with 3 stars or more is neither traded nor transferred', () => {
  const held = [THREE_STAR, { ...THREE_STAR, individualAttack: 6 }, {}];

  expect(plan(held, { isMeta: () => true, tradeValue: () => 'low' })).toEqual({
    add: { 'Remote Trade': 'b' },
    transfer: 'c',
  });
});

test('every perfect one of the meta is a favourite, and only the best of any other form', () => {
  const held = [PERFECT, { ...PERFECT, cpMultiplier: LEVEL_50 }, { ...PERFECT, favorite: true }];
  const some = tagged({ maxLevel: '' });

  expect(plan(held, { settings: some })).toEqual({
    create: ['Hundo'],
    add: { Hundo: 'abc' },
    favourite: 'b',
    sparePerfect: 'ac',
  });

  expect(plan(held, { settings: some, isMeta: () => true })).toEqual({
    create: ['Hundo'],
    add: { Hundo: 'abc' },
    favourite: 'ab',
  });

  // Of two as good, the one that is a favourite already is the best.
  expect(
    plan([
      { ...PERFECT, tags: ['Hundo'] },
      { ...PERFECT, tags: ['Hundo'], favorite: true },
    ]),
  ).toEqual({
    sparePerfect: 'a',
  });

  // One that another rule or the reader's own tag keeps leaves nothing to decide.
  expect(plan([{ ...PERFECT, tags: ['Mine'] }, { ...PERFECT, display: { pokemonBadge: 1 } }, PERFECT])).toMatchObject({
    sparePerfect: 'c',
  });
});

test('a perfect Shadow, Dynamax or Gigantamax one is a spare only beside a better one of the same', () => {
  const perfect = (level: number, display: Partial<Display> = {}): Held => ({
    ...PERFECT,
    cpMultiplier: level,
    display,
  });
  const spares = (...held: Held[]) => read(planOf(exportOf(held)))['sparePerfect'];
  const kinds = [{ alignment: 1 }, { breadModeEnum: 1 }, { breadModeEnum: 2 }, { alignment: 1, breadModeEnum: 2 }];

  for (const kind of kinds) {
    expect(spares(perfect(LEVEL_50), perfect(LEVEL_20, kind)), 'beside an ordinary one').toBeUndefined();
    expect(spares(perfect(LEVEL_20), perfect(LEVEL_50, kind)), 'above an ordinary one').toBeUndefined();
    expect(spares(perfect(LEVEL_50, kind), perfect(LEVEL_20, kind)), 'beside its own').toBe('b');
  }

  expect(spares(...kinds.map((kind, at) => perfect(LEVEL_50 - at / 10, kind)))).toBeUndefined();

  // A purified one is no Shadow, and stands beside an ordinary one as it does in a trade.
  expect(spares(perfect(LEVEL_50), perfect(LEVEL_20, { alignment: 2 }))).toBe('b');
  expect(spares(perfect(LEVEL_50, { alignment: 2 }), perfect(LEVEL_20, { alignment: 1 }))).toBeUndefined();
});

test('a blank tag turns its rule off, and one the reader renames is no longer the strategy’s', () => {
  const held = [shiny({ ...PERFECT, tags: ['Hundo'] })];

  expect(plan(held, { settings: tagged({ perfect: ' ', livingShiny: '' }) })).toEqual({});
  expect(plan(held, { settings: tagged({ perfect: ' 100 ', livingShiny: '' }) })).toEqual({
    create: ['100'],
    add: { 100: 'a' },
    favourite: 'a',
  });
});

test('a tag is the one the settings name whatever its capitals, and goes by its name in the account', () => {
  const perfect: Held = { ...PERFECT, tags: ['hundo'] };
  const shadow: Held = { tags: ['SHADOW'], display: { alignment: 1 } };
  const apart = tagged({ perfect: 'PERFECT', shadow: 'perfect' });

  expect(plan([perfect, shadow])).toEqual({ favourite: 'a', transfer: 'b' });

  // Not fitting the rule it is of.
  expect(plan([{ tags: ['hundo'] }, PERFECT])).toMatchObject({ remove: { hundo: 'a' }, add: { hundo: 'b' } });

  // Two rules with one tag between them, which is made once.
  expect(plan([PERFECT, { display: { alignment: 1 } }], { settings: apart })).toMatchObject({
    create: ['perfect'],
    add: { perfect: 'ab' },
  });

  // And the tag the game makes itself, which is never to be made.
  expect(plan([{}], { settings: tagged({ trade: 'remote trade' }), tradeValue: () => 'high' })).toEqual({
    add: { 'Remote Trade': 'a' },
  });
});

test('a rule given the reserved tag is off, as that tag is the reader’s to put on', () => {
  expect(plan([PERFECT], { settings: tagged({ perfect: 'Reserved' }) })).toEqual({ transfer: 'a' });
  expect(plan([{}], { settings: tagged({ trade: 'Reserved' }), tradeValue: () => 'low' })).toEqual({
    leftAlone: 'a',
  });
});

test('with the trade rule off, what is worth trading or rare is left alone', () => {
  const held = [{}, shiny(PERFECT), shiny({ nickname: 'Plain' }), { nickname: 'Plain' }];

  expect(
    plan(held, {
      settings: tagged({ trade: '', perfect: '', livingShiny: '' }),
      tradeValue: ({ nickname }) => (nickname === 'Plain' ? null : 'low'),
    }),
  ).toEqual({ transfer: 'd', leftAlone: 'abc' });
});

test('two rules can share a tag, which stays while either fits', () => {
  const settings = tagged({ livingShiny: 'Living', livingBackground: 'Living' });
  const held = [
    shiny({ tags: ['Living'], favorite: true, display: { locationCard: { locationCard: CARD } } }),
    shiny({ tags: ['Living'], favorite: true }),
  ];

  expect(plan(held, { settings })).toEqual({});

  // The first keeps the tag for its background alone, which makes no favourites here, and stays the favourite it was.
  expect(
    plan([held[0] ?? {}, shiny(PERFECT)], {
      settings: { ...settings, favourites: { ...settings.favourites, livingBackground: false } },
    }),
  ).toEqual({
    create: ['Hundo'],
    add: { Hundo: 'b', Living: 'b' },
    favourite: 'b',
  });
});

test('a tag two rules share does not settle which of two is the best', () => {
  // Both have it once the first is tagged for its background, and the costume would go to the older one after all.
  const worn = { formName: COSTUME };
  const held = [
    { pokemonId: 25, display: { ...worn, ...CARDED.display } },
    { pokemonId: 25, display: worn, tags: ['Living'], favorite: true },
  ];

  expect(plan(held, { settings: tagged({ livingCostume: 'Living', livingBackground: 'Living' }) })).toEqual({
    remove: { Living: 'b' },
    add: { Living: 'a' },
    favourite: 'a',
    unfavourite: 'b',
    unvalued: 'b',
  });
});

test('a Pokémon the game data does not know is counted and left alone', () => {
  const held = [
    { pokemonId: 9999, display: { formName: 'Newmon' } },
    { display: { formName: 'PidgeySomethingNew' }, tags: ['Hundo'] },
    { pokemonId: 25, display: { formName: 'PikachuNormal', costume: 9999 } },
    { display: { costume: 9999 } },
  ];

  expect(plan(held)).toEqual({ unknown: 'abcd' });
});

test('an unknown move leaves a Pokémon in the plan', () => {
  const rows = rowsOf(exportOf([{ move1: 9999 }]), DATA);

  expect(rows.map(isUnknown)).toEqual([true]);
  expect(plan([{ move1: 9999 }])).toEqual({ transfer: 'a' });
});

test('every form that no trade takes is one the game data has, and is offered for none', () => {
  for (const [species, made] of Object.entries(MADE_FORMS)) {
    for (const name of made) {
      const form = DATA.forms.find((one) => one.species === species && one.form === name);

      if (!form) {
        throw new Error(`the game data has no ${species} ${name}`);
      }

      const held = { pokemonId: form.dex, display: { formName: `${species}${name}`.replaceAll(' ', '') } };

      expect(plan([held]), `${species} ${name}`).toEqual({ leftAlone: 'a' });
    }
  }
});

/** The export once the reader has made every change in `made`, and trimmed nothing. */
function applied(snapshot: Snapshot, made: Plan): Snapshot {
  const ids = (rows: readonly Row[]) => new Set(rows.map(({ id }) => id));
  const change = (changes: Plan['add'], tag: string) => ids(changes.find((one) => one.tag === tag)?.rows ?? []);
  const tags = [...snapshot.tags, ...made.create.map((name) => ({ id: `new ${name}`, name }))];
  const [favourite, unfavourite, named] = [made.favourite, made.unfavourite, made.name].map(ids) as Set<string>[];
  const after = (has: boolean, tag: string, id: string) =>
    change(made.add, tag).has(id) || (has && !change(made.remove, tag).has(id));

  return {
    ...snapshot,
    tags,
    pokemons: snapshot.pokemons.map((mon) => ({
      ...mon,
      favorite: favourite?.has(mon.id) || (mon.favorite && !unfavourite?.has(mon.id)),
      nickname: named?.has(mon.id) ? 'Trainer' : mon.nickname,
      markedRemoteTradable: after(mon.markedRemoteTradable, 'Remote Trade', mon.id),
      pokemonTagIds: tags.flatMap((tag) => (after(mon.pokemonTagIds.includes(tag.id), tag.name, mon.id) ? tag.id : [])),
    })),
  };
}

test('once every change is made, a new export asks for no more', () => {
  const demo = parseSnapshot(new TextDecoder().decode(fixture(new URL(`../../${DEMO_STATS}`, import.meta.url))));
  const settings = tagged({ reserved: 'Raids', perfect: 'Keepers' });
  const asked: Asked = {
    settings,
    tradeValue: (row) => (row.shiny ? 'medium' : row.background !== 'none' ? 'high' : row.dex === 25 ? 'low' : null),
    isMeta: ({ dex }) => dex !== null && dex % 5 === 0,
  };

  const first = planOf(demo, asked);
  const second = planOf(applied(demo, first), asked);

  // Every kind of change is in the first, or the second would show nothing.
  expect(Object.keys(read(first))).toEqual(
    expect.arrayContaining(['create', 'remove', 'add', 'favourite', 'name', 'transfer']),
  );

  expect(
    read({ ...second, sparePerfect: [], unvalued: [], tooNew: [], transfer: [], leftAlone: [], unknown: [] }),
  ).toEqual({});

  for (const kind of ['sparePerfect', 'transfer'] as const) {
    expect(
      second[kind].map(({ id }) => id),
      kind,
    ).toEqual(first[kind].map(({ id }) => id));
  }
});

test('of two perfect ones alike, the spare stays the same one once the changes have made the other a favourite', () => {
  const buddy = { ...PERFECT, display: { pokemonBadge: 1 } };
  const own = { ...PERFECT, favorite: true };
  const lapsed = { ...PERFECT, favorite: true, tags: ['Living Shiny'] };

  for (const [held, spare] of [
    // The Best Buddy is kept for that, so there is nothing to decide.
    [[buddy, own], undefined],
    [[PERFECT, buddy], 'a'],
    [[PERFECT, own], 'a'],
    [[PERFECT, lapsed], 'b'],
  ] as const) {
    const first = exportOf(held);
    const made = planOf(first);

    expect(read(made)['sparePerfect']).toBe(spare);
    expect(read(planOf(applied(first, made)))).toEqual(spare === undefined ? {} : { sparePerfect: spare });
  }
});

/**
 * The trade values, held to what `trade-values.ts` asks of an entry: that its search is one the page can settle on any
 * Pokémon, that it names its species, and that there is a Pokémon in the game for it to find. A costume or a background
 * spelled wrong finds nothing and says nothing, so without the last a slip would read as a Pokémon worth nothing.
 *
 * The names are looked up in the frozen game master, which has every one the list draws on, so the site's file can
 * follow upstream without breaking this.
 */

import { MADE_FORMS } from './made-forms.js';
import { TRADE_VALUES, tradeValueOf, type TradeValue } from './trade-values.js';
import { judging } from '../search/judge.js';
import { read } from '../search/parse.js';
import { RANGES_BY_ID, TERMS_BY_ID } from '../search/terms.js';
import { group, isGroup, leafText, type Leaf, type Node } from '../search/tree.js';
import { byForm, holding, JUDGE as judge, NOW, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { treeOf } from '../testing/search.js';
import type { Row } from '../inventory/snapshot.mts';
import { expect, test } from 'vitest';

/** One of the fixture's Pokémon with nothing about it that a search in the list looks for. */
const PLAIN: Row = {
  ...byForm('PikachuNormal'),
  nickname: null,
  tags: [],
  gender: 'female',
  shiny: false,
  shadow: false,
  purified: false,
  max: null,
  costume: [],
  costumeEvolves: null,
  background: 'none',
  backgroundName: null,
  origin: 'wild',
  level: 20,
  unboostedLevel: 20,
  caught: Date.UTC(2023, 5, 15),
};

/** One Pokémon of every form in the game that is no costume. */
const POKEMON: readonly Row[] = DATA.forms
  .filter(({ costume }) => !costume)
  .map(({ dex, species, form, types }) => ({ ...PLAIN, dex, number: dex, species, form, types }));

/** A Pokémon by its species and form, failing loudly where the game has none. */
function pokemon(species: string, fields: Partial<Row> = {}): Row {
  const found = POKEMON.find((row) => row.species === species && (!('form' in fields) || row.form === fields.form));

  if (!found) {
    throw new Error(`the game data has no ${fields.form ?? ''} ${species}`);
  }

  return { ...found, ...fields };
}

/** Each `+name` the list can ask a family by: a species' own name, since a part of one can reach several families. */
const FAMILIES = new Set(DATA.forms.map(({ species }) => `+${species.toLowerCase()}`));

const leavesOf = (node: Node): readonly Leaf[] => (isGroup(node) ? node.parts.flatMap(leavesOf) : [node]);

/** Every way a search can be met, each as the pills it takes: one part of every `any`, and all of every `all`. */
const waysOf = (node: Node): readonly (readonly Leaf[])[] => {
  if (!isGroup(node)) {
    return [[node]];
  }

  const parts = node.parts.map(waysOf);

  return node.junction === 'any'
    ? parts.flat()
    : parts.reduce((ways, next) => ways.flatMap((way) => next.map((more) => [...way, ...more])), [[]]);
};

const written = (leaves: readonly Leaf[]) => leaves.map(leafText).join(' & ');

/** Whether a pill names a species, as `+caterpie` or as `species("Pichu")`. */
const namesSpecies = (leaf: Leaf) =>
  !leaf.negated && (leaf.kind === 'name' || (leaf.kind === 'atom' && leaf.name === 'species'));

const { slots, slotTypes } = holding(PLAIN, 'Dragon Breath', 'Roar of Time', 'Spacial Rend');

/** What a Pokémon has to be for each pill the list uses that asks of more than its form, costume and background. */
const FIELDS: Readonly<Record<string, Partial<Row>>> = {
  'shiny': { shiny: true },
  'male': { gender: 'male' },
  'purified': { purified: true, shadow: false },
  'dynamax': { max: 'dynamax' },
  'gigantamax': { max: 'gigantamax' },
  'research': { origin: 'quest' },
  'gbl': { origin: 'vsseeker' },
  'year2019': { caught: Date.UTC(2019, 4, 8) },
  'level(-14.5)': { level: 9, unboostedLevel: 9 },
  'adventureeffect': { slots, slotTypes },
};

/**
 * The costumes a species has had, and those the export gives by a number, which says nothing of who wears them. Every
 * form counts as one, since the frozen game master has the Clones' `Copy 2019` as a form that is no costume.
 */
const costumesOf = (dex: number | null) => [
  ...DATA.forms.flatMap(({ dex: own, form }) => (own === dex && form !== null ? [form] : [])),
  ...DATA.costumeIcons.flatMap(({ dex: own, name }) => (own === dex ? [name] : [])),
  ...Object.values(DATA.costumes).map(({ name }) => name),
];

/** What one way of meeting a search asks of the costume or the background, null where it asks for none. */
function asking(way: readonly Leaf[], name: 'costume' | 'background') {
  const leaves = way.filter(
    (leaf) =>
      !leaf.negated && ((leaf.kind === 'atom' && leaf.name === name) || (leaf.kind === 'term' && leaf.id === name)),
  );

  return leaves.length === 0 ? null : group('all', leaves);
}

/**
 * Each of these Pokémon that is of the species one way of meeting a search names, made to fit the rest of it: in every
 * costume and with every background it asks for.
 */
function* candidates(way: readonly Leaf[], from: readonly Row[]) {
  const fields = Object.assign({}, ...way.map((leaf) => FIELDS[leafText(leaf) ?? ''])) as Partial<Row>;
  const species = group('all', way.filter(namesSpecies));
  const costume = asking(way, 'costume');
  const background = asking(way, 'background');

  const backgrounds: readonly Partial<Row>[] =
    background === null
      ? [{}]
      : Object.values(DATA.backgroundNames)
          .map((backgroundName) => ({ background: 'location' as const, backgroundName }))
          .filter((shown) => judge(background, { ...PLAIN, ...shown }) === 'yes');

  for (const row of from.filter((one) => judge(species, one) === 'yes')) {
    const costumes: readonly Partial<Row>[] =
      costume === null
        ? [{}]
        : costumesOf(row.dex)
            .map((name) => ({ costume: [name] }))
            .filter((worn) => judge(costume, { ...row, ...worn }) === 'yes');

    for (const worn of costumes) {
      for (const shown of backgrounds) {
        yield { ...row, ...fields, ...worn, ...shown };
      }
    }
  }
}

test.each(TRADE_VALUES)('$value: $search', ({ search }) => {
  const { tree, error } = read(search);

  expect(error).toBeNull();

  const leaves = leavesOf(tree ?? group('all'));

  const leftToGame = leaves.filter(
    (leaf) =>
      (leaf.kind === 'term' && TERMS_BY_ID.get(leaf.id)?.leftToGame !== undefined) ||
      (leaf.kind === 'range' && RANGES_BY_ID.get(leaf.id)?.leftToGame !== undefined) ||
      (leaf.kind === 'atom' && leaf.name === 'filter'),
  );

  expect(leftToGame.map(leafText)).toEqual([]);

  const names = leaves.flatMap((leaf) => (leaf.kind === 'name' ? [leaf.text] : []));

  expect(names.filter((name) => !FAMILIES.has(name))).toEqual([]);

  const ways = waysOf(tree ?? group('all'));

  expect(ways.filter((way) => way.filter(namesSpecies).length !== 1).map(written)).toEqual([]);

  const findingNothing = ways.filter((way) => {
    const asked = group('all', way);

    return ![...candidates(way, POKEMON)].some((row) => judge(asked, row) === 'yes');
  });

  expect(findingNothing.map(written)).toEqual([]);
});

/** Whether the game never puts a Pokémon up for a Remote Trade. */
const neverUp = (row: Row) =>
  row.shadow ||
  judge(treeOf('mythical, zygarde, eternatus'), row) === 'yes' ||
  MADE_FORMS[row.species ?? '']?.includes(row.form ?? '') === true;

test('no search finds a Pokémon the game never puts up for a Remote Trade', () => {
  const never = [...POKEMON, ...POKEMON.map((row) => ({ ...row, shadow: true }))].filter(neverUp);

  const found = TRADE_VALUES.flatMap(({ search }) =>
    waysOf(treeOf(search)).flatMap((way) => {
      const asked = group('all', way);

      // Asked again, since a search for a purified Pokémon makes one that is no longer a Shadow.
      const rows = [...candidates(way, never)].filter((row) => neverUp(row) && judge(asked, row) === 'yes');

      const names = rows.map(({ shadow, form, species }) =>
        [shadow && 'Shadow', form, species].filter(Boolean).join(' '),
      );

      return [...new Set(names)].map((name) => `${name}: ${written(way)}`);
    }),
  );

  expect(found).toEqual([]);
});

test('no search is unsure on a Pokémon the game data knows all of', () => {
  const asked = TRADE_VALUES.map(({ search }) => ({ search, tree: treeOf(search) }));
  const known = [...ROWS.filter(({ dex }) => dex !== null), ...POKEMON.map((row) => ({ ...row, shiny: true }))];
  const unsure = asked.filter(({ tree }) => known.some((row) => judge(tree, row) === 'unsure'));

  expect(unsure.map(({ search }) => search)).toEqual([]);
});

const valueOf = tradeValueOf(judge);

test.each<[what: string, row: Row, value: TradeValue | null]>([
  ['a shiny Snorlax in a nightcap', pokemon('Snorlax', { shiny: true, costume: ['Nightcap'] }), 'high'],
  ['the same not shiny', pokemon('Snorlax', { costume: ['Nightcap'] }), null],
  ['a shiny Bidoof', pokemon('Bidoof', { shiny: true }), 'low'],
  ['a shiny Bibarel', pokemon('Bibarel', { shiny: true }), 'low'],
  ['a Pidgey', pokemon('Pidgey'), null],
  ['a shiny Bidoof named Pichu', pokemon('Bidoof', { shiny: true, nickname: 'Pichu', tags: ['Pichu'] }), 'low'],
  ['a shiny Bidoof in a costume it has no value in', pokemon('Bidoof', { shiny: true, costume: ['Jan 2020'] }), null],
  [
    'a shiny Bidoof with a background it has no value with',
    pokemon('Bidoof', { shiny: true, background: 'location', backgroundName: 'Osaka GO Fest 2025' }),
    null,
  ],
  ['a shiny Shadow Bidoof', pokemon('Bidoof', { shiny: true, shadow: true }), null],
  ['a shiny Mew', pokemon('Mew', { shiny: true }), null],

  // Its background is high on a Kyurem that is not fused.
  [
    'a shiny Black Kyurem with a background',
    pokemon('Kyurem', {
      form: 'Black',
      shiny: true,
      background: 'location',
      backgroundName: 'Los Angeles GO Tour 2025',
    }),
    null,
  ],

  // Medium as a Legendary however it was caught, and high for some ways, so the highest wins.
  ['a shiny Zapdos from a raid', pokemon('Zapdos', { form: null, shiny: true, origin: 'raid' }), 'medium'],
  ['a shiny Zapdos from research', pokemon('Zapdos', { form: null, shiny: true, origin: 'quest', level: 15 }), 'high'],
  ['a shiny Zapdos from the wild', pokemon('Zapdos', { form: null, shiny: true, level: 9, unboostedLevel: 9 }), 'high'],
  ['a shiny Galarian Zapdos from the wild', pokemon('Zapdos', { form: 'Galarian', shiny: true, level: 9 }), 'medium'],

  // One line, all of it low, and the baby medium as well.
  ['a shiny Pichu', pokemon('Pichu', { shiny: true }), 'medium'],
  ['a shiny Pikachu', pokemon('Pikachu', { shiny: true }), 'low'],

  // One costume, given out again in 2023.
  [
    'a shiny Detective Pikachu of 2019',
    pokemon('Pikachu', { shiny: true, costume: ['Feb 2019'], caught: Date.UTC(2019, 4, 8) }),
    'high',
  ],
  ['a shiny Detective Pikachu of 2023', pokemon('Pikachu', { shiny: true, costume: ['Feb 2019'] }), 'medium'],
])('%s is %s', (_what, row, value) => {
  expect(valueOf(row)).toBe(value);
});

test.each<[what: string, fields: Partial<Row>, value: TradeValue | null]>([
  ['a shiny Lapras', { shiny: true }, 'low'],
  ['one not shiny', {}, null],
  ['a shiny Shadow one', { shiny: true, shadow: true }, null],
  ['a shiny purified one', { shiny: true, purified: true }, 'low'],
  ['a shiny Dynamax one', { shiny: true, max: 'dynamax' }, null],
  ['a shiny Gigantamax one', { shiny: true, max: 'gigantamax' }, 'medium'],
])('%s is worth the same whatever its tags say it is', (_what, fields, value) => {
  const lapras = pokemon('Lapras', fields);

  expect(valueOf(lapras)).toBe(value);

  for (const tag of ['Shadow', 'Purified', 'Dynamax', 'Gigantamax', 'Shiny', 'Costume', 'Background']) {
    expect(valueOf({ ...lapras, tags: [tag] }), tag).toBe(value);
  }
});

test('a Pokémon every search finds is high, and one the judge is unsure about has no value', () => {
  expect(tradeValueOf(() => 'yes')(PLAIN)).toBe('high');
  expect(tradeValueOf(() => 'unsure')(PLAIN)).toBeNull();
});

test('no search reads the time, so a value holds for as long as the export and the game data do', () => {
  let reads = 0;

  const clock = {
    valueOf() {
      reads += 1;

      return NOW;
    },
  };

  const timed = judging({ rows: ROWS, data: DATA, now: clock as unknown as number });
  const evolved = { ...byForm('PikachuNormal'), tempEvolution: { kind: 1, until: NOW, cp: 3000 } };
  const ask = (leaf: Leaf) => [...ROWS, evolved].forEach((row) => timed(leaf, row));

  TRADE_VALUES.flatMap(({ search }) => leavesOf(read(search).tree as Node)).forEach(ask);
  expect(reads).toBe(0);

  // As one that does would.
  leavesOf(treeOf('age0')).forEach(ask);
  expect(reads).toBeGreaterThan(0);
});

/**
 * Made-up exports, for the shapes no real one holds: every form at once, 50,000 Pokémon, names that are markup.
 * `prepare.mts` writes each set below to `.cache/qa/exports/`, under its name. A script that needs one of its own
 * builds it with `mon` and `written`:
 *
 *   import { mon, written } from 'CHECKOUT/.claude/skills/qa-testing/scripts/exports.mts';
 *
 *   writeFileSync('two.json', written({ pokemons: [mon({ cp: 10 }), mon({ cp: 500 }, { shiny: true })] }));
 */

import { readFileSync } from 'node:fs';

import type { GameData } from '../../../../src/core/game-master.mts';
import { DEMO_STATS, GAME_MASTER } from '../../../../src/generated.ts';

type Fields = Record<string, unknown>;

const ROOT = new URL('../../../../', import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, ROOT), 'utf8')) as unknown;

const { cpm, forms } = read(GAME_MASTER) as GameData;

/**
 * The demo phone's first Pokémon, a plain Pikachu. It has every field the site needs, and of those an export may leave
 * out it lacks `preBoostedCp`, `preBoostedAdditionalCpMultiplier`, `megaEvolvedForms` and `originalOwnerNickname`.
 */
const [PIKACHU] = (read(DEMO_STATS) as { pokemons: [Fields] }).pokemons;

/** Past what a number holds exactly, as a real one's ids are. */
let id = 1_000_000_000_000_000_001n;

/** One stored Pokémon, that Pikachu but for `over`, and for `display` in its `pokemonDisplay`. */
export function mon(over: Fields = {}, display: Fields = {}): Fields {
  id += 1n;

  return {
    ...PIKACHU,
    id,
    favorite: false,
    originEvents: [],
    pokemonTagIds: [],
    pokemonDisplay: { ...(PIKACHU.pokemonDisplay as Fields), ...display },
    ...over,
  };
}

/** The id of a made-up tag. An export writes a tag's own as text, and as a bare number on each Pokémon with the tag. */
const tagId = (at: number) => 900_000_000_000_000_001n + BigInt(at);

/** `JSON.rawJSON`, which TypeScript's own library does not declare yet. */
const { rawJSON } = JSON as unknown as { rawJSON: (text: string) => unknown };

/** An export as PGSharp writes one, its 64-bit ids as bare numbers. */
export const written = (fields: Fields): string =>
  JSON.stringify({ account: { name: 'MadeUpTrainer' }, tags: [], pokemons: [], ...fields }, (_, value: unknown) =>
    typeof value === 'bigint' ? rawJSON(String(value)) : value,
  );

/** Numbers from 0 to 1 that come out the same for the same seed, so a random case can be run again. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;

  // Mulberry32.
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;

    let mixed = Math.imul(state ^ (state >>> 15), state | 1);

    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

type Form = GameData['forms'][number];

/** The name an export gives a form, `FlabebeBlue`, which is the game's own less its accents, spaces and signs. */
const formName = ({ species, form }: Form) =>
  `${species}${form ?? 'Normal'}`.normalize('NFKD').replace(/[^A-Za-z0-9]/g, '');

/** `count` Pokémon as varied as an account's, the same ones for the same seed but for their ids. */
export function crowd(count: number, seed = 1): Fields {
  const random = seeded(seed);
  const under = (limit: number) => Math.floor(random() * limit);
  const oneIn = (chance: number) => under(chance) === 0;
  const plain = forms.filter(({ costume }) => !costume);
  const tags = Array.from({ length: 20 }, (_, at) => ({ id: String(tagId(at)), name: `Tag ${at}` }));

  const pokemons = Array.from({ length: count }, () => {
    const form = plain[under(plain.length)] as Form;

    return mon(
      {
        pokemonId: form.dex,
        cp: 10 + under(4_500),
        cpMultiplier: cpm[under(cpm.length)]?.[1],
        individualAttack: under(16),
        individualDefense: under(16),
        individualStamina: under(16),
        maxStamina: 10 + under(300),
        move1: 200 + under(150),
        move2: 13 + under(120),
        move3: oneIn(3) ? 13 + under(120) : 0,
        heightM: 0.2 + under(300) / 100,
        weightKg: 1 + under(3_000) / 10,
        size: under(6),
        favorite: oneIn(10),
        isLucky: oneIn(15),
        nickname: oneIn(6) ? `Nick ${under(500)}` : '',
        pokemonTagIds: oneIn(5) ? [tagId(under(tags.length))] : [],
        creationTimeMs: 1_467_800_000_000 + under(1e6) * 330_000,
        tradedTimeMs: oneIn(9) ? 1_600_000_000_000 + under(1e6) * 190_000 : 0,
        hatchedFromEgg: oneIn(12),
      },
      { formName: formName(form), shiny: oneIn(8), gender: 1 + under(2), alignment: oneIn(10) ? 1 + under(2) : 0 },
    );
  });

  return { tags, pokemons };
}

/** What a stranger could put in a nickname, a tag or a trainer's name to be drawn on the page. */
export const HOSTILE = [
  '<img src=x onerror="window.qaRan=1">',
  '"><script>window.qaRan=1</script>',
  'javascript:window.qaRan=1',
  '</style><style>*{display:none}',
  'url("https://example.invalid/x")',
  '__proto__',
  'constructor',
  "'; rm -rf / #",
  '$(reboot)',
  '`id`',
  'a&b,c|d!e(f)"g',
  '\u202Eright to left\u202C',
  '\u0000nul',
  'two\nlines\tand a tab',
  '\uD800 half a pair',
  '👨‍👩‍👧‍👦🇦🇺',
  'x'.repeat(5_000),
  '   ',
];

const hostile = () => ({
  account: { name: HOSTILE[0] },
  tags: HOSTILE.map((name, at) => ({ id: String(tagId(at)), name })),
  pokemons: HOSTILE.flatMap((text, at) => [
    mon({ nickname: text }),
    mon({ pokemonTagIds: [tagId(at)], originEvents: [text] }),
    mon({ tradedTimeMs: 1_700_000_000_000, originalOwnerNickname: text }),
    mon({}, { formName: text }),
  ]),
});

/** One Pokémon for each value a field could not hold in a real account, or holds only at an edge. */
const boundary = () => {
  const edges: Record<string, unknown[]> = {
    cp: [0, -5, 10, 1.5, 9_999_999],
    cpMultiplier: [0, -1, 0.094, 5],
    individualAttack: [0, 15, 16, -1],
    maxStamina: [0, 99_999],
    creationTimeMs: [0, -1, 4_102_444_800_000, 900_000_000_000_000],
    tradedTimeMs: [1, 900_000_000_000_000],
    size: [0, 6],
    heightM: [0, -1, 1_000],
    weightKg: [0],
    pokemonId: [0, -1, 1.5, 1_026, 99_999],
    move1: [0, -1, 99_999],
    move2: [0],
    pokeball: [0, 99],
    originEvents: [[''], Array.from({ length: 200 }, () => 'gofest2026')],
  };
  const displays: Fields = {
    gender: [0, 9],
    costume: [-1, 99_999],
    alignment: [9],
    breadModeEnum: [1, 2, 9],
    formName: ['', 'PikachuNotAForm'],
    locationCard: [{ locationCard: 0 }, { locationCard: 99_999 }],
  };
  const each = (table: Fields, make: (one: Fields) => Fields) =>
    Object.entries(table).flatMap(([field, values]) => (values as unknown[]).map((value) => make({ [field]: value })));

  return { pokemons: [...each(edges, (one) => mon(one)), ...each(displays, (one) => mon({}, one))] };
};

/** Every set, by the name of its file. The site reads each of these. */
export const SETS: Record<string, () => string> = {
  'none': () => written({}),
  'one': () => written({ pokemons: [mon()] }),
  'eggs': () => written({ pokemons: [6n, 7n].map((egg) => ({ id: egg, isEgg: true, pokemonDisplay: null })) }),
  'another-trainer': () => written({ account: { name: 'AnotherTrainer' }, pokemons: [mon({ cp: 321 })] }),
  'same-id': () => written({ pokemons: [mon({ id: 5n, cp: 11 }), mon({ id: 5n, cp: 22 })] }),
  'every-form': () => {
    const one = (form: Form, at: number) =>
      mon({ pokemonId: form.dex, cp: 100 + at }, { formName: formName(form), shiny: at % 2 === 0 });

    return written({ pokemons: forms.map(one) });
  },
  'boundary': () => written(boundary()),
  'hostile': () => written(hostile()),
  'crowd-1k': () => written(crowd(1_000)),
  'crowd-20k': () => written(crowd(20_000)),
  'crowd-50k': () => written(crowd(50_000)),
};

/** Files the site has to turn away, leaving what it held before as it was. */
export const REFUSED: Record<string, () => string> = {
  'refused-empty': () => '',
  'refused-cut-short': () => written(crowd(20)).slice(0, -500),
  'refused-html': () => '<!doctype html><title>Sign in</title>',
  'refused-null': () => 'null',
  'refused-list': () => '[]',
  'refused-no-pokemons': () => '{"tags":[]}',
  'refused-text-cp': () => written({ pokemons: [mon({ cp: '500' })] }),
  'refused-deep': () => `{"pokemons":${'['.repeat(200_000)}${']'.repeat(200_000)},"tags":[]}`,
};

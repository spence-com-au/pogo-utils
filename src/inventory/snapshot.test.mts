/**
 * The rows the converter makes of a made-up PGSharp export, read against the real game master so the species, forms and
 * types are the game's own. The export is `fixtures/snapshot.json`, thirteen entries — twelve Pokémon and an egg —
 * chosen for the fields that are worth a test rather than a real account: a form named off the suffix, an accented
 * species whose ASCII enum must fold to meet it, a costume named off a form and one stated by number alone, a costume
 * on a species with no ordinary form, a shadow and a purified, a Dynamax and a Gigantamax, a best buddy whose level is
 * its base multiplier and its boost together, a size the game recorded and one derived from the height, a location's
 * background and an event's, a Pokémon in Hyper Training, one offered for a Remote Trade, a species the game master
 * does not know, and the egg, which is left out.
 */

import { countryOf, placed } from './country.mts';
import {
  BALLS,
  baseForm,
  ORIGINS,
  exportedOn,
  gameFavouritesOf,
  parseSnapshot,
  rowsOf,
  trainerOf,
  type Display,
  type Mon,
  type Snapshot,
} from './snapshot.mts';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, vi } from 'vitest';
import { cpOf, type Form } from '../core/game-master.mts';
import { DATA } from '../testing/game-master.mts';

const SNAPSHOT = JSON.parse(readFileSync(new URL('./fixtures/snapshot.json', import.meta.url), 'utf8')) as Snapshot;

const rows = rowsOf(SNAPSHOT, DATA);
const byDex = (dex: number) => rows.find((row) => row.raw.pokemonId === dex);
const byForm = (formName: string) => rows.find((row) => row.raw.formName === formName);

// The fixture's Pikachu as a Pokémon `pokemonId` the export names `formName`, a spelling the fixture does not carry.
function rowFormed(pokemonId: number, formName: string) {
  const mon = SNAPSHOT.pokemons.find((candidate) => candidate.pokemonId === 25);

  if (!mon?.pokemonDisplay) {
    throw new Error('the fixture has no Pikachu');
  }

  const pokemonDisplay = { ...mon.pokemonDisplay, formName };

  return rowsOf({ ...SNAPSHOT, pokemons: [{ ...mon, pokemonId, pokemonDisplay }] }, DATA)[0];
}

test('an egg is left out and the rest are numbered from 1 in order', () => {
  expect(rows.map((row) => row.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  expect(rows.some((row) => row.raw.pokemonId === 1)).toBe(false);
});

test('an ordinary Pokémon reads straight off the export', () => {
  expect(byDex(25)).toMatchObject({
    id: '1000000000000000001',
    species: 'Pikachu',
    nickname: null,
    dex: 25,
    form: null,
    gender: 'male',
    favourite: true,
    tags: ['Keepers'],
    shiny: false,
    lucky: false,
    size: 'average',
    shadow: false,
    purified: false,
    max: null,
    cp: 764,
    hp: 86,
    level: 20,
    iv: { attack: 1, defense: 2, stamina: 3 },
    weight: 6,
    height: 0.41,
    types: ['Electric'],
    notes: [],
    unknownForm: false,
    costume: [],
  });
});

test('a form is named off the suffix, past the species prefix', () => {
  expect(byDex(105)).toMatchObject({ species: 'Marowak', form: 'Alola', types: ['Fire', 'Ghost'] });
  expect(byDex(201)).toMatchObject({ species: 'Unown', form: 'R', gender: 'genderunknown' });
  expect(byDex(386)).toMatchObject({
    species: 'Deoxys',
    form: 'Attack',
    nickname: 'Sparky',
    lucky: true,
    level: 25,
  });
});

test('an accented species folds to meet the export ASCII enum, resolving the form with no false note', () => {
  expect(byDex(669)).toMatchObject({ species: 'Flabébé', form: 'Blue', notes: [] });
});

test("a best buddy's level is its base multiplier and boost together, not the base alone", () => {
  // Dragonite's cpMultiplier (0.5974) is level 20 on its own; its additionalCpMultiplier (0.2429) carries it to 50.
  expect(byDex(149)).toMatchObject({ species: 'Dragonite', level: 50 });
});

test('the level without the boost is read off the pre-boosted fields the export fills in on the buddy alone', () => {
  const dragonite = SNAPSHOT.pokemons.find((mon) => mon.pokemonDisplay?.formName === 'DragoniteNormal');

  if (!dragonite) {
    throw new Error('the fixture has no Dragonite');
  }

  const levels = (fields: Partial<Mon>) => {
    const row = rowsOf({ ...SNAPSHOT, pokemons: [{ ...dragonite, ...fields }] }, DATA)[0];

    return { level: row?.level, unboostedLevel: row?.unboostedLevel };
  };

  const form = DATA.forms.find(({ dex }) => dex === dragonite.pokemonId);

  if (!form) {
    throw new Error('the game master has no Dragonite');
  }

  const iv = {
    attack: dragonite.individualAttack,
    defense: dragonite.individualDefense,
    stamina: dragonite.individualStamina,
  };
  const multiplierAt = (level: number) => DATA.cpm.find(([at]) => at === level)?.[1] ?? NaN;

  // What raising a Pokémon caught at `from` to `to` adds, as a 32-bit float, the precision the export writes it in.
  const added = (from: number, to: number) => Math.fround(multiplierAt(to) - multiplierAt(from));

  // A made-up Best Buddy, caught at 20 and powered up to 30, which its boost puts at 31 while it is out as the buddy.
  const buddy = {
    cp: cpOf(form, iv, multiplierAt(31)),
    cpMultiplier: Math.fround(multiplierAt(20)),
    additionalCpMultiplier: added(20, 31),
    preBoostedCp: cpOf(form, iv, multiplierAt(30)),
    preBoostedAdditionalCpMultiplier: added(20, 30),
  };

  // The CPs the comment on `preBoostedCp` gives.
  expect(buddy).toMatchObject({ cp: 3305, preBoostedCp: 3251 });

  expect(levels(buddy)).toEqual({ level: 31, unboostedLevel: 30 });

  // One at 30 never powered up has a pre-boosted multiplier of 0, and `preBoostedCp` still says the boost is in.
  const unpowered = {
    cpMultiplier: Math.fround(multiplierAt(30)),
    additionalCpMultiplier: added(30, 31),
    preBoostedAdditionalCpMultiplier: 0,
  };

  expect(levels({ ...buddy, ...unpowered })).toEqual({ level: 31, unboostedLevel: 30 });

  // The rest carry both at 0, and the made-up export leaves them out.
  expect(levels({ ...buddy, preBoostedCp: 0, preBoostedAdditionalCpMultiplier: 0 })).toEqual({
    level: 31,
    unboostedLevel: 31,
  });
  expect(byDex(149)).toMatchObject({ level: 50, unboostedLevel: 50 });

  // Fields left over from a boost no longer on are not read (#1594): the same Best Buddy swapped out and powered up to
  // 30.5, with the export still holding the 30 it was at under the boost, reads 30.5.
  expect(levels({ ...buddy, additionalCpMultiplier: added(20, 30.5) })).toEqual({
    level: 30.5,
    unboostedLevel: 30.5,
  });

  // Nor are they on a Pokémon that is not a Best Buddy, which no boost reaches.
  const plain = dragonite.pokemonDisplay && { ...dragonite.pokemonDisplay, pokemonBadge: 0 };

  expect(levels({ ...buddy, pokemonDisplay: plain })).toEqual({ level: 31, unboostedLevel: 31 });
});

test('a Best Buddy is the one Pokémon the export badges', () => {
  expect(byForm('DragoniteNormal')?.bestBuddy).toBe(true);
  expect(rows.filter((row) => row.bestBuddy)).toHaveLength(1);
});

test('Normal and Unset fall back to the ordinary form', () => {
  expect(byDex(3)?.form).toBeNull();
  expect(byDex(700)).toMatchObject({ species: 'Sylveon', form: null });
});

test('shadow, purified, Dynamax and Gigantamax come off their enums', () => {
  expect(byDex(4)).toMatchObject({ shadow: true, purified: false, max: 'dynamax' });
  expect(byDex(700)).toMatchObject({ shadow: false, purified: true });
  expect(byDex(3)?.max).toBe('gigantamax');
});

test('the Gigantamax state only Rapid Strike Urshifu has counts as Gigantamax, and the Crowned forms’ as neither', () => {
  const venusaur = SNAPSHOT.pokemons.find((mon) => mon.pokemonId === 3);

  if (!venusaur?.pokemonDisplay) {
    throw new Error('the fixture has no Venusaur');
  }

  const display = venusaur.pokemonDisplay;
  const maxOf = (pokemonId: number, formName: string, breadModeEnum: number) =>
    rowsOf(
      { ...SNAPSHOT, pokemons: [{ ...venusaur, pokemonId, pokemonDisplay: { ...display, formName, breadModeEnum } }] },
      DATA,
    )[0]?.max;

  expect(maxOf(892, 'UrshifuSingleStrike', 2)).toBe('gigantamax');
  expect(maxOf(892, 'UrshifuRapidStrike', 3)).toBe('gigantamax');
  expect(maxOf(892, 'UrshifuRapidStrike', 1)).toBe('dynamax');
  expect(maxOf(888, 'ZacianCrownedSword', 4)).toBeNull();
});

test('the Max move levels come off breadMoves, 0 for one not listed', () => {
  // Charmander has its attack at 2 and Max Spirit at 1, Venusaur its attack at 1, and Pikachu has none.
  expect(byDex(4)?.maxMoves).toEqual({ attack: 2, guard: 0, spirit: 1 });
  expect(byDex(3)?.maxMoves).toEqual({ attack: 1, guard: 0, spirit: 0 });
  expect(byDex(25)?.maxMoves).toEqual({ attack: 0, guard: 0, spirit: 0 });
});

test('size is the height band, which the recorded enum stands in for where no band holds the height', () => {
  expect(byDex(105)?.size).toBe('XL');
  expect(byDex(3)?.size).toBe('XXL');
  expect(byDex(700)?.size).toBe('XXS');

  // Size 0 (unrecorded) at 0.8 m falls in Charmander's XL band of [0.75, 0.9].
  expect(byDex(4)?.size).toBe('XL');

  // The middle band draws no badge, nor does the recorded 3 on a species the game master lacks.
  expect(byDex(25)?.size).toBe('average');
  expect(byDex(9999)?.size).toBe('average');
});

test('a size goes by the height over the recorded enum, and is unknown where neither settles it', () => {
  const pikachu = SNAPSHOT.pokemons.find((mon) => mon.pokemonId === 25);

  if (!pikachu?.pokemonDisplay) {
    throw new Error('the fixture has no Pikachu');
  }

  const display = pikachu.pokemonDisplay;
  const sized = (fields: Partial<Mon>) => rowsOf({ ...SNAPSHOT, pokemons: [{ ...pikachu, ...fields }] }, DATA)[0]?.size;

  // Pikachu's middle band runs from 0.3 m to 0.5 m, XL's to 0.6 m and XXL's to 0.7 m, where its bands stop.
  expect(sized({ size: 0, heightM: 0.4 })).toBe('average');
  expect(sized({ size: 0, heightM: 0.9 })).toBeNull();
  expect(sized({ size: 4, heightM: 0.9 })).toBe('XL');

  // The export writes 0.6 m as the 32-bit float it is, a hair over the 64-bit 0.6, and the game still has it on the
  // edge, which goes to XL, whatever enum is recorded.
  expect(sized({ size: 5, heightM: 0.6000000238418579 })).toBe('XL');
  expect(sized({ size: 5, heightM: 0.65 })).toBe('XXL');

  // The Minior Meteor forms have no bands at all, and a species the game master lacks has no form to take them from.
  const meteor = { pokemonId: 774, pokemonDisplay: { ...display, formName: 'MiniorMeteorBlue' } };

  expect(sized({ ...meteor, size: 0 })).toBeNull();
  expect(sized({ ...meteor, size: 2 })).toBe('XS');
  expect(sized({ size: 0, pokemonId: 9999 })).toBeNull();

  // An enum past the five is a size newer than this reader, whatever band the height is in.
  expect(sized({ size: 6, heightM: 0.4 })).toBeNull();
});

test('a costume named by a form is written under costume, with the base form kept, not under form', () => {
  expect(byForm('PikachuGofest2026CapRed')).toMatchObject({
    species: 'Pikachu',
    form: null,
    costume: ['Gofest 2026 Cap Red'],
    types: ['Electric'],
  });
});

test('a costume on a species with no ordinary form keeps the base its name points at', () => {
  // Sinistea has no null form, only Antique and Phony; the A Halloween costume sits on Antique, not the shorter Phony.
  expect(byDex(854)).toMatchObject({ species: 'Sinistea', form: 'Antique', costume: ['A Halloween 2026 01'] });
});

test('a costume over a regional form keeps that form and its types, which its name need not say', () => {
  expect(rowFormed(222, 'CorsolaSpring2026')).toMatchObject({
    form: 'Galarian',
    costume: ['Spring 2026'],
    types: ['Ghost'],
  });

  // Armored Mewtwo's stats are its own, and no other form's.
  expect(rowFormed(150, 'MewtwoA')).toMatchObject({ form: null, costume: ['A'], types: ['Psychic'] });

  const formsOf = (species: string) => DATA.forms.filter((form) => form.species === species);

  const costumed = (species: string, form: string, fields: Partial<Form>) => {
    const base = formsOf(species).find((one) => one.form === form);

    return base && baseForm(formsOf(species), { ...base, form: 'Spring 2027', costume: true, ...fields })?.form;
  };

  // Made up: a costume over a form that only its stats tell from the ordinary one, and one with stats of its own over a
  // form its types tell.
  expect(costumed('Dialga', 'Origin', {})).toBe('Origin');
  expect(costumed('Corsola', 'Galarian', { attack: 1 })).toBe('Galarian');
});

test('a form the game master does not have is noted, with the base form kept, not filed silently under it', () => {
  const unmatched = rowFormed(25, 'PikachuNoSuchForm');

  expect(unmatched).toMatchObject({ species: 'Pikachu', form: null, unknownForm: true, costume: [] });
  expect(unmatched?.notes).toEqual(['The game data here doesn’t know form PikachuNoSuchForm yet']);
});

test('a species with no ordinary form falls back to its shortest-named one where no costume points at a base', () => {
  // Sinistea has only Antique and Phony; with no costume to name a base, the shorter Phony stands in, and a suffix it
  // does not have is noted all the same.
  expect(rowFormed(854, 'SinisteaNormal')).toMatchObject({ form: 'Phony', unknownForm: false, notes: [] });
  expect(rowFormed(854, 'SinisteaNoSuchForm')).toMatchObject({
    form: 'Phony',
    unknownForm: true,
    notes: ['The game data here doesn’t know form SinisteaNoSuchForm yet'],
  });
});

test('a costume stated by number alone is the one the game’s costume enum names', () => {
  // Sylveon's `formName` names no costume, so it is the export's number 7, which is `NOVEMBER_2018` in the enum.
  expect(byDex(700)?.costume).toEqual(['November 2018']);
  expect(byDex(25)?.costume).toEqual([]);
});

test('a costume numbered past the vended enum lists the dex candidates, and is null where there is one alone', () => {
  const sylveon = SNAPSHOT.pokemons.find((mon) => mon.pokemonId === 700);

  if (!sylveon?.pokemonDisplay) {
    throw new Error('the fixture has no Sylveon');
  }

  const newer = { ...sylveon, pokemonDisplay: { ...sylveon.pokemonDisplay, costume: 100_000 } };

  // The row carries every costume the dex could wear (minus the ones that are forms, which `formName` would have named)
  // — not null, which is "nothing answered", and not the empty list, which is "wears none".
  const candidates = [
    ...new Set(DATA.costumeIcons.filter((costume) => costume.dex === 700).map((costume) => costume.name)),
  ];

  expect(candidates.length).toBeGreaterThan(1);
  expect(rowsOf({ ...SNAPSHOT, pokemons: [newer] }, DATA)[0]?.costume).toEqual(candidates);

  // Psyduck has had one, which on its own would say that is the costume it wears.
  const display = { ...newer.pokemonDisplay, formName: 'PsyduckNormal' };
  const [psyduck] = rowsOf({ ...SNAPSHOT, pokemons: [{ ...newer, pokemonId: 54, pokemonDisplay: display }] }, DATA);

  expect(psyduck).toMatchObject({ species: 'Psyduck', unknownForm: false, costume: null });
});

test('a tag the export does not list is dropped', () => {
  expect(byDex(105)?.tags).toEqual(['Trade']);
});

test('the game’s own Remote Trade tag is one more tag, called that, beside the reader’s own', () => {
  // The fixture's Flabébé is the one the export marks, and has no tag of its own.
  expect(rows.filter((row) => row.tags.includes('Remote Trade')).map((row) => row.raw.formName)).toEqual([
    'FlabebeBlue',
  ]);
  expect(byForm('FlabebeBlue')?.tags).toEqual(['Remote Trade']);

  const marked = rowsOf(
    { ...SNAPSHOT, pokemons: SNAPSHOT.pokemons.map((mon) => ({ ...mon, markedRemoteTradable: true })) },
    DATA,
  );

  expect(marked.find((row) => row.raw.pokemonId === 105)?.tags).toEqual(['Trade', 'Remote Trade']);
});

test('a gender the export leaves unset is none of the three on a genderless form, and unknown elsewhere', () => {
  // The fixture's Pikachu as another species, its gender left unset.
  const unset = (pokemonId: number, formName: string) => {
    const mon = SNAPSHOT.pokemons.find((one) => one.pokemonDisplay?.formName === 'PikachuNormal');

    if (!mon?.pokemonDisplay) {
      throw new Error('the fixture has no PikachuNormal');
    }

    const display = { ...mon.pokemonDisplay, formName, gender: 0 };

    return rowsOf({ ...SNAPSHOT, pokemons: [{ ...mon, pokemonId, pokemonDisplay: display }] }, DATA)[0]?.gender;
  };

  // The user's one Eternatus comes this way. Pikachu has genders, and the game master does not know Mysterymon.
  expect(unset(890, 'EternatusNormal')).toBe('none');
  expect(unset(25, 'PikachuNormal')).toBeNull();
  expect(unset(9999, 'MysterymonNormal')).toBeNull();
});

test('a species the game master does not know is left null with a note, not filed under a guess', () => {
  // Its number is the export's own, which is all a dex span, a generation or a count reads.
  expect(byDex(9999)).toMatchObject({
    species: null,
    dex: null,
    number: 9999,
    form: null,
    unknownForm: false,
    types: [],
  });

  expect(byDex(9999)?.notes).toContain('The game data here doesn’t know species 9999 yet');
});

test('what only the export knows is read off it', () => {
  expect(byDex(105)).toMatchObject({
    caught: 1600000000000,
    tradedAt: 1650000000000,
    hatched: false,
    party: true,
    defender: false,
    background: 'location',
    megaLevel: null,
  });

  expect(byDex(3)).toMatchObject({
    tradedAt: null,
    hatched: true,
    defender: true,
    background: 'none',
    megaLevel: 2,
  });

  expect(byDex(201)).toMatchObject({
    caught: 1553047200000,
    tradedAt: null,
    hatched: false,
    party: false,
    defender: false,
    background: 'none',
    megaLevel: null,
  });
});

test('a traded Pokémon keeps the trainer it came from, and one never traded or with no name there has none', () => {
  const from = (tradedTimeMs: number, originalOwnerNickname?: string | null) => {
    const pokemons = SNAPSHOT.pokemons.slice(0, 1).map((mon) => ({ ...mon, tradedTimeMs, originalOwnerNickname }));

    return rowsOf({ ...SNAPSHOT, pokemons }, DATA)[0]?.tradedFrom;
  };

  expect(from(1650000000000, 'MadeUpFriend')).toBe('MadeUpFriend');
  expect(from(1650000000000, '')).toBeNull();
  expect(from(1650000000000, null)).toBeNull();
  expect(from(1650000000000)).toBeNull();
  expect(from(0, 'MadeUpFriend')).toBeNull();
});

test('what was put into a Pokémon is counted as the export has it, and is none where it says nothing', () => {
  const put = (fields: Partial<Mon>) => {
    const pokemons = SNAPSHOT.pokemons.slice(0, 1).map((mon) => ({ ...mon, ...fields }));
    const { powerUps, walkedKm, buddyCandy, battles } =
      rowsOf(parseSnapshot(JSON.stringify({ ...SNAPSHOT, pokemons })), DATA)[0] ?? {};

    return { powerUps, walkedKm, buddyCandy, battles };
  };

  expect(
    put({ numUpgrades: 40, buddyKmWalked: 240.96, buddyCandyAwarded: 47, pvpCombatStats: { numTotal: 9, numWon: 4 } }),
  ).toEqual({ powerUps: 40, walkedKm: 240, buddyCandy: 47, battles: { total: 9, won: 4 } });

  const none = { powerUps: 0, walkedKm: 0, buddyCandy: 0, battles: { total: 0, won: 0 } };

  expect(put({ buddyKmWalked: 0.99, pvpCombatStats: null })).toEqual(none);

  // `JSON.stringify` drops a field left undefined, as an export older than it lacks one.
  expect(put({ buddyKmWalked: undefined })).toEqual(none);
});

/** The fixture as text, its first two Pokémon under these ids and with these battle parties, each written as it is. */
const partied = (parties: string) =>
  JSON.stringify({ ...SNAPSHOT, pokemons: SNAPSHOT.pokemons.slice(0, 2), account: { playerPreferences: 'PARTIES' } })
    .replace('"1000000000000000001"', '13000000000000000001')
    .replace('"1000000000000000002"', '13000000000000000002')
    .replace('"PARTIES"', parties);

const teamsIn = (parties: string) => rowsOf(parseSnapshot(partied(parties)), DATA).map(({ teams }) => teams);

test('a Pokémon is on each battle team that lists its id, though the ids are too long for a number', () => {
  const party = (name: string, league: string, ids: string) =>
    `{"name":"${name}","teamNumber":0,"combatLeagueId":"${league}","ids":[${ids}]}`;

  // The two ids are one number once rounded.
  expect(
    teamsIn(
      `{"battleParties":{"battleParties":[${[
        party('Bubbles', 'COMBAT_LEAGUE_DEFAULT_GREAT', '13000000000000000001'),
        party('Big', 'COMBAT_LEAGUE_DEFAULT_MASTER', '13000000000000000001,13000000000000000002'),
        party('Moon', 'COMBAT_LEAGUE_DEFAULT_ULTRA', '13000000000000000002'),
        party('Big', 'BREAD_LEAGUE_DEFAULT_MASTER', '13000000000000000002'),
        party('', 'COMBAT_LEAGUE_NEW', '13000000000000000002'),
      ].join()}]}}`,
    ),
  ).toEqual([
    [
      { league: 'Great League', name: 'Bubbles' },
      { league: 'Master League', name: 'Big' },
    ],
    [
      { league: 'Master League', name: 'Big' },
      { league: 'Ultra League', name: 'Moon' },
      { league: 'Max Battle', name: 'Big' },
      { league: null, name: 'Unnamed' },
    ],
  ]);
});

test('battle teams missing or in a shape this does not know leave every Pokémon on none', () => {
  expect(rows.every(({ teams }) => teams.length === 0)).toBe(true);

  for (const parties of [
    'null',
    '7',
    '{}',
    '{"battleParties":null}',
    '{"battleParties":[]}',
    '{"battleParties":{"battleParties":{}}}',
    '{"battleParties":{"battleParties":[null,7,"team",{},{"ids":null},{"ids":{}},{"ids":[null,0,{}]}]}}',
  ]) {
    expect(teamsIn(parties), parties).toEqual([[], []]);
  }

  expect(rowsOf(parseSnapshot(JSON.stringify({ ...SNAPSHOT, account: null })), DATA)).toHaveLength(rows.length);
});

test('the last Mega Evolution is kept with when it ends and its CP, whether or not it has ended, and none is null', () => {
  // The fixture's Venusaur was last a Mega Venusaur until 1 June 2026, which the export keeps naming after it ends.
  expect(byDex(3)).toMatchObject({ cp: 3100, tempEvolution: { kind: 1, until: 1780300800000, cp: 3139 } });
  expect(byDex(25)?.tempEvolution).toBeNull();

  const pokemons = SNAPSHOT.pokemons.map((mon) => ({ ...mon, tempEvoCp: undefined }));
  const without = rowsOf({ ...SNAPSHOT, pokemons }, DATA).find(({ dex }) => dex === 3);

  expect(without?.tempEvolution).toEqual({ kind: 1, until: 1780300800000, cp: null });
});

test('every Mega Evolution taken is kept, and an export that leaves them out has taken none', () => {
  expect(byDex(3)?.megaEvolved).toEqual([1]);
  expect(byDex(25)?.megaEvolved).toEqual([]);
});

test('a background is a location’s or an event’s by the game master, and unknown for a card it is too old for', () => {
  const marowak = SNAPSHOT.pokemons.find((mon) => mon.pokemonDisplay?.formName === 'MarowakAlola');

  if (!marowak?.pokemonDisplay) {
    throw new Error('the fixture has no Alolan Marowak');
  }

  const display = marowak.pokemonDisplay;
  const shown = (card: Display['locationCard']) =>
    rowsOf({ ...SNAPSHOT, pokemons: [{ ...marowak, pokemonDisplay: { ...display, locationCard: card } }] }, DATA)[0]
      ?.background;

  expect(byDex(149)?.background).toBe('special');
  expect(byDex(149)?.backgroundName).toBe('Season 19 Delightful Days 2025');
  expect(byDex(105)?.backgroundName).toBe('Barcelona City Safari 2023');
  expect(byDex(201)?.backgroundName).toBeNull();
  expect(byDex(105)?.backgroundImage).toBe('lc_CitySafari2023_barcelona_2023');
  expect(byDex(149)?.backgroundImage).toBe('sb_Season19_DelightfulDays');
  expect(byDex(201)?.backgroundImage).toBeNull();
  expect(byDex(105)?.backgroundEffect).toBeNull();
  expect(byDex(149)?.backgroundEffect).toBe('bgfx_DelightfulDays');
  expect(byDex(201)?.backgroundEffect).toBeNull();

  // A background's picture and effect as the game master names them, a black picture included: which of them the card
  // draws is `backgroundArt`'s to say.
  const named = (card: number) => {
    const [row] = rowsOf(
      { ...SNAPSHOT, pokemons: [{ ...marowak, pokemonDisplay: { ...display, locationCard: { locationCard: card } } }] },
      DATA,
    );

    return [row?.backgroundImage, row?.backgroundEffect];
  };

  expect(named(224)).toEqual(['sb_GoTour2026_mega', 'bgfx_Mega']);
  expect(named(424)).toEqual(['sb_black', 'bgfx_Diwali_2026']);
  expect(named(100_000)).toEqual([null, null]);
  expect(shown({ locationCard: 7 })).toBe('location');
  expect(shown({ locationCard: 108 })).toBe('special');
  expect(shown({ locationCard: 100_000 })).toBeNull();

  // 0 is the enum's own unset, as null is the export's.
  expect(shown({ locationCard: 0 })).toBe('none');
  expect(shown(null)).toBe('none');
});

test('whether a profile can show the background is the game master’s, and unknown for a card it is too old for', () => {
  const marowak = SNAPSHOT.pokemons.find((mon) => mon.pokemonDisplay?.formName === 'MarowakAlola');

  if (!marowak?.pokemonDisplay) {
    throw new Error('the fixture has no Alolan Marowak');
  }

  const display = marowak.pokemonDisplay;
  const profiled = (card: Display['locationCard']) =>
    rowsOf({ ...SNAPSHOT, pokemons: [{ ...marowak, pokemonDisplay: { ...display, locationCard: card } }] }, DATA)[0]
      ?.profileBackground;

  // Card 7 is one a profile can show, and card 108 is not.
  expect(profiled({ locationCard: 7 })).toBe(true);
  expect(profiled({ locationCard: 108 })).toBe(false);
  expect(profiled({ locationCard: 100_000 })).toBeNull();
  expect(profiled({ locationCard: 0 })).toBe(false);
  expect(profiled(null)).toBe(false);
});

test('the raw game IDs are kept beside the row', () => {
  expect(byDex(105)?.raw).toEqual({
    id: '1000000000000000002',
    pokemonId: 105,
    form: 100,
    formName: 'MarowakAlola',
    costume: 0,
    gender: 2,
    size: 4,
    alignment: 0,
    breadMode: 0,
    move1: 219,
    move2: 35,
    move3: 247,
    cpMultiplier: 0.667934,
    additionalCpMultiplier: 0,
    originDetailCase: 3,
    originEvents: [],
    capturedS2CellId: '1343377822152916992',
    locationCard: 7,
    pokeball: 5,
  });
});

test('the ball is named off its number, `none` for the enum’s unset and unknown for one past the table', () => {
  expect(byDex(105)?.ball).toBe('Premier Ball');
  expect(byDex(201)?.ball).toBe('Master Ball');
  expect(byDex(149)?.ball).toBe('GO Safari Ball');

  const marowak = SNAPSHOT.pokemons.find((mon) => mon.pokemonDisplay?.formName === 'MarowakAlola');

  if (!marowak) {
    throw new Error('the fixture has no Alolan Marowak');
  }

  const caughtIn = (pokeball: number) => rowsOf({ ...SNAPSHOT, pokemons: [{ ...marowak, pokeball }] }, DATA)[0]?.ball;

  expect([1, 2, 3, 4, 5, 6, 7, 8].map(caughtIn)).toEqual([
    'Poké Ball',
    'Great Ball',
    'Ultra Ball',
    'Master Ball',
    'Premier Ball',
    'Beast Ball',
    'GO Safari Ball',
    'GO Safari Ball',
  ]);
  expect(caughtIn(0)).toBe('none');
  expect(caughtIn(9)).toBeNull();
  expect(caughtIn(101)).toBeNull();
});

/**
 * Read against the installed protocol package, so a new version that numbers the balls differently fails here in its
 * Dependabot pull request rather than naming every Pokémon's ball wrong. Its `PokemonProto` types `pokeball` as an
 * `Item`, which is what makes that enum the one the export's number is in.
 */
test('the balls are numbered as the protocol package’s `Item` enum numbers them', () => {
  const typings = readFileSync(createRequire(import.meta.url).resolve('@na-ji/pogo-protos/compiled.d.ts'), 'utf8');
  const proto = /\binterface IPokemonProto \{([^}]*)\}/.exec(typings)?.[1] ?? '';
  const items = /\benum Item \{([^}]*)\}/.exec(typings)?.[1] ?? '';
  const numbered = new Map(
    [...items.matchAll(/(\w+) = (\d+)/g)].map(([, name = '', number]) => [Number(number), name]),
  );

  expect(proto).toMatch(/\bpokeball\?: \(POGOProtos\.Rpc\.Item\|null\);/);
  expect(numbered.get(0)).toBe('ITEM_UNKNOWN');
  expect(Object.keys(BALLS).map((number) => [Number(number), numbered.get(Number(number))])).toEqual([
    [1, 'ITEM_POKE_BALL'],
    [2, 'ITEM_GREAT_BALL'],
    [3, 'ITEM_ULTRA_BALL'],
    [4, 'ITEM_MASTER_BALL'],
    [5, 'ITEM_PREMIER_BALL'],
    [6, 'ITEM_BEAST_BALL'],
    [7, 'ITEM_WILD_BALL'],
    [8, 'ITEM_WILD_BALL_PREMIER'],
  ]);

  // And no ball past the table: every `ITEM_…_BALL` the enum numbers is in it.
  const balls = [...numbered].filter(([, name]) => /^ITEM_\w*_BALL(?:_\w+)?$/.test(name)).map(([number]) => number);

  expect(balls).toEqual(Object.keys(BALLS).map(Number));
});

test('a Pokémon is in Hyper Training where the export flags it', () => {
  expect(rows.filter((row) => row.training).map((row) => row.raw.formName)).toEqual(['DeoxysAttack']);
});

/**
 * No export seen yet has a Pokémon in training, so the flag is read by its name in the protocol package: a new version
 * that drops or renames it fails here in its Dependabot pull request.
 */
test('the training flag is the protocol package’s `is_actively_training`', () => {
  const typings = readFileSync(createRequire(import.meta.url).resolve('@na-ji/pogo-protos/compiled.d.ts'), 'utf8');
  const proto = /\binterface IPokemonProto \{([^}]*)\}/.exec(typings)?.[1] ?? '';

  expect(proto).toMatch(/\bis_actively_training\?: \(boolean\|null\);/);
});

test('origin fields read off the export, null and empty where an older export leaves them out', () => {
  // Pikachu is case 1 with a GO Fest badge; MarowakAlola is case 3 (raid) with no event; UnownR has no originDetail.
  expect(byDex(25)?.raw).toMatchObject({ originDetailCase: 1, originEvents: ['gofest2026'] });
  expect(byDex(105)?.raw).toMatchObject({ originDetailCase: 3, originEvents: [] });
  expect(byDex(201)?.raw).toMatchObject({ originDetailCase: null, originEvents: [] });

  expect(byDex(25)).toMatchObject({ origin: 'wild', events: ['gofest2026'] });
  expect(byDex(105)).toMatchObject({ origin: 'raid', events: [] });
  expect(byDex(201)).toMatchObject({ origin: 'none', events: [] });
});

test('the country is the one its place is in, and null where the export has no place', () => {
  const inCountries = placed(rows);
  const countryIn = (dex: number) => inCountries.findLast((row) => row.raw.pokemonId === dex)?.country;

  // Barcelona, where a hatched Pokémon's Egg came from in London, Brisbane and New York, whose id is below 0.
  expect([105, 3, 25, 854].map(countryIn)).toEqual(['Spain', 'United Kingdom', 'Australia', 'United States']);

  // Unown's place is the 0 the export has for none, and an export without the field leaves out the first Pikachu's.
  expect(countryIn(201)).toBeNull();
  expect(inCountries.find((row) => row.raw.pokemonId === 25)?.country).toBeNull();
});

test('how it was caught is named off its case, `none` where no origin was recorded and unknown past the table', () => {
  const pikachu = SNAPSHOT.pokemons.find((mon) => mon.pokemonId === 25);

  if (!pikachu) {
    throw new Error('the fixture has no Pikachu');
  }

  const caught = (originDetail: Mon['originDetail'], isStampCollectionReward?: boolean) =>
    rowsOf({ ...SNAPSHOT, pokemons: [{ ...pikachu, originDetail, isStampCollectionReward }] }, DATA)[0]?.origin;

  expect(caught({ originDetailCase: 2 })).toBe('egg');
  expect(caught({ originDetailCase: 13 })).toBe('breadbattle');

  // Case 0 sets no branch, and an export that leaves `originDetail` out or blank records none either.
  expect(caught({ originDetailCase: 0 })).toBe('none');
  expect(caught(null)).toBe('none');
  expect(caught(undefined)).toBe('none');
  expect(caught({ originDetailCase: 0 }, false)).toBe('none');

  // Nor does a stamp rally's reward, which a flag of its own marks.
  expect(caught({ originDetailCase: 0 }, true)).toBe('stampcollection');

  expect(caught({ originDetailCase: 14 })).toBeNull();
});

/**
 * Read against the installed protocol package, as the balls are. The export's `originDetailCase` is the number of the
 * `PokemonCreateDetail` field that is set, which the package's encoder writes into each field's tag as
 * `number << 3 | 2`, so a version that renumbers the fields fails here rather than naming every origin wrong.
 */
test('the origins are numbered as the protocol package numbers `PokemonCreateDetail`’s fields', () => {
  const compiled = readFileSync(createRequire(import.meta.url).resolve('@na-ji/pogo-protos/compiled.js'), 'utf8');
  const start = compiled.indexOf('PokemonCreateDetail.encode=function');
  const encoder = compiled.slice(start, compiled.indexOf('return w}', start));
  const fields = [...encoder.matchAll(/m\.(\w+)_detail,w\.uint32\((\d+)\)/g)].map(
    ([, name = '', tag]) => [Number(tag) >> 3, name.replaceAll('_', '')] as const,
  );

  expect(start).toBeGreaterThan(-1);
  expect(Object.fromEntries(fields)).toEqual(ORIGINS);
});

test('the moves keep their slots, an empty one null and one the game master does not number by its number', () => {
  // 219 is Quick Attack, 35 Discharge, 247 Focus Blast — the game master's own numbers.
  expect(byDex(105)?.slots).toEqual(['Quick Attack', 'Discharge', 'Focus Blast']);
  expect(byDex(25)?.slots).toEqual(['Quick Attack', 'Discharge', null]);
  expect(byDex(9999)?.slots).toEqual(['Quick Attack', 99999, null]);
});

test('each move is typed by its number, the moves sharing a name each keeping its own type', () => {
  const pikachu = SNAPSHOT.pokemons.find((mon) => mon.pokemonId === 25);

  if (!pikachu) {
    throw new Error('the fixture has no Pikachu');
  }

  // Weather Ball (Water) and Techno Blast (Douse), which `combat` has by name as the first of each, Fire and Normal.
  const [row] = rowsOf({ ...SNAPSHOT, pokemons: [{ ...pikachu, move2: 295, move3: 339 }] }, DATA);

  expect(row?.slots).toEqual(['Quick Attack', 'Weather Ball', 'Techno Blast']);
  expect(row?.slotTypes).toEqual(['Normal', 'Water', 'Water']);
  expect(byDex(9999)?.slotTypes).toEqual(['Normal', 99999, null]);
});

test('a numbered costume says whether it can evolve, and no costume or one named by its form leaves it unsaid', () => {
  const sylveon = SNAPSHOT.pokemons.find((mon) => mon.pokemonId === 700);

  if (!sylveon?.pokemonDisplay) {
    throw new Error('the fixture has no Sylveon');
  }

  const display = sylveon.pokemonDisplay;
  const wearing = (costume: number) =>
    rowsOf({ ...SNAPSHOT, pokemons: [{ ...sylveon, pokemonDisplay: { ...display, costume } }] }, DATA)[0];

  // The game's enum numbers `FALL_2022` 57 and `FALL_2022_NOEVOLVE` 58, which share a name.
  expect(wearing(57)).toMatchObject({ costume: ['Fall 2022'], costumeEvolves: true });
  expect(wearing(58)).toMatchObject({ costume: ['Fall 2022'], costumeEvolves: false });
  expect(wearing(100_000)?.costumeEvolves).toBeNull();

  expect(byDex(25)?.costumeEvolves).toBeNull();
  expect(byForm('PikachuGofest2026CapRed')?.costumeEvolves).toBeNull();
});

test('the trainer comes off the account block, and is null where the export leaves one out or names none', () => {
  // The real export carries `account.name`; the fixture snapshot is older, with no `account`, so the trainer is null.
  expect(trainerOf(SNAPSHOT)).toBeNull();
  expect(trainerOf({ ...SNAPSHOT, account: { name: 'Alice' } })).toEqual({ name: 'Alice' });

  // An empty name is nothing answered, not a nameless trainer, since the export only reaches this once a sign-in has.
  expect(trainerOf({ ...SNAPSHOT, account: { name: '' } })).toBeNull();
  expect(trainerOf({ ...SNAPSHOT, account: {} })).toBeNull();
});

/** `bytes` as field `number` of a protobuf message, fewer than 128 of them. */
const field = (number: number, bytes: string | Uint8Array) => {
  const value = Buffer.from(bytes);

  return Buffer.concat([Buffer.from([(number << 3) | 2, value.length]), value]);
};

/** A search as the game's `SearchFilterQueryProto` holds it, a name or a query it lacks left out. */
const saved = (name: string, query: string) =>
  Buffer.concat([...(name === '' ? [] : [field(1, name)]), ...(query === '' ? [] : [field(2, query)])]);

/** What the page reads of an export whose `account` holds this, through the real parser. */
const favouritesIn = (account: unknown) =>
  gameFavouritesOf(parseSnapshot(JSON.stringify({ account, pokemons: [], tags: [] })));

const preferring = (...parts: Uint8Array[]) =>
  favouritesIn({ playerPreferences: { searchFilterPreferenceBase64: Buffer.concat(parts).toString('base64') } });

test('the searches saved in the game come off the account in its order, and the recent ones do not', () => {
  expect(
    preferring(
      field(1, saved('', 'pikachu')),
      field(2, saved('Apex', 'lugia,ho-oh&shadow')),
      field(2, saved('', 'xxl')),
      field(2, saved('Empty', '')),
      field(1, saved('', 'eevee')),
      field(2, saved('★ flabébé', 'flabébé')),
      field(2, saved('Apex too', 'lugia,ho-oh&shadow')),
    ),
  ).toEqual([
    { name: 'Apex', query: 'lugia,ho-oh&shadow' },
    { name: '', query: 'xxl' },
    { name: 'Empty', query: '' },
    { name: '★ flabébé', query: 'flabébé' },
    { name: 'Apex too', query: 'lugia,ho-oh&shadow' },
  ]);

  expect(preferring(field(1, saved('', 'pikachu')))).toEqual([]);
});

test('a field the game adds to its saved searches is stepped over, in the list and in a search', () => {
  const [number, bytes] = [Buffer.from([0x18, 0x96, 0x01]), field(9, Uint8Array.of(0xff, 0xfe))];

  expect(preferring(number, field(2, Buffer.concat([bytes, saved('Big', 'xxl'), number])), bytes)).toEqual([
    { name: 'Big', query: 'xxl' },
  ]);
});

test('an export with no saved searches, or with some that do not decode, answers null and is not refused', () => {
  const whole = Buffer.concat([field(2, saved('Big', 'xxl')), field(2, saved('Small', 'xxs'))]);

  expect(gameFavouritesOf(SNAPSHOT)).toBeNull();

  for (const account of [undefined, null, 'AshK', {}, { playerPreferences: null }, { playerPreferences: 7 }]) {
    expect(favouritesIn(account), JSON.stringify(account)).toBeNull();
  }

  for (const searchFilterPreferenceBase64 of ['', null, 12, {}, 'not base64!', 'AAAAA']) {
    const account = { playerPreferences: { searchFilterPreferenceBase64 } };

    expect(favouritesIn(account), String(searchFilterPreferenceBase64)).toBeNull();
  }

  // Cut inside the second search, and a name that is no UTF-8.
  expect(preferring(whole.subarray(0, -1))).toBeNull();
  expect(preferring(field(2, field(1, Uint8Array.of(0xff))))).toBeNull();
});

/** Read against the installed protocol package, as the origins are, whose encoder cannot be run here. */
test('the saved searches are numbered as the protocol package numbers them', () => {
  const compiled = readFileSync(createRequire(import.meta.url).resolve('@na-ji/pogo-protos/compiled.js'), 'utf8');

  const numbered = (message: string) => {
    const start = compiled.indexOf(`${message}.encode=function`);
    const encoder = compiled.slice(start, compiled.indexOf('return w}', start));
    const names = [...encoder.matchAll(/if\(m\.(\w+)!=null/g)].map(([, name = '']) => name);

    return Object.fromEntries([...encoder.matchAll(/w\.uint32\((\d+)\)/g)].map(([, tag], at) => [names[at], tag]));
  };

  // Each tag is `number << 3 | 2`.
  expect(numbered('SearchFilterPreferenceProto')).toEqual({ recent_searches: '10', favorite_searches: '18' });
  expect(numbered('SearchFilterQueryProto')).toEqual({ title: '10', query: '18' });
});

test('the day of the export comes off the front of its time, and is null where that is missing or not a date', () => {
  // `Date` does not know the zone name, and in UTC this is still the 3rd.
  expect(exportedOn({ ...SNAPSHOT, time: '2026-12-04 10:15:00 AEDT' })).toEqual(new Date(2026, 11, 4));
  expect(exportedOn({ ...SNAPSHOT, time: '2026-12-04' })).toEqual(new Date(2026, 11, 4));

  expect(exportedOn(SNAPSHOT)).toBeNull();

  for (const time of ['', 'yesterday', '4 December 2026', '2026-13-04 10:15:00', '2026-02-30 10:15:00', '0001-01-01']) {
    expect(exportedOn({ ...SNAPSHOT, time }), time).toBeNull();
  }

  // Unpinned by the schema, so a release that retypes it still reaches here.
  expect(exportedOn({ ...SNAPSHOT, time: 1_796_339_700 as unknown as string })).toBeNull();
});

test('parseSnapshot keeps the ids as strings whatever their length and leaves other numbers alone', () => {
  // Bare numbers in the text — a 19-digit id past what a double holds, and a short tag id, which has to become a
  // string in `pokemonTagIds` to meet the string-keyed tag even though it fits a number. The Mon's `pokemonDisplay`
  // is null, so `validateSnapshot` short-circuits past the other Mon fields the row converter never reaches on a
  // null-display entry (matching `rowsOf`'s own skip), leaving the reviver as what this test pins.
  const text =
    '{"pokemons":[{' +
    '"id":3000000000000000001,"isEgg":false,"cp":1234,"creationTimeMs":1600000000123,' +
    '"pokemonTagIds":[5000000000000000003,123],"pokemonDisplay":null' +
    ',"capturedS2CellId":-8520150126091560319},{"id":2,"isEgg":true,"capturedS2CellId":0}],' +
    '"tags":[{"id":"5000000000000000003","name":"Keepers"},{"id":"123","name":"Short"}]}';

  const snapshot = parseSnapshot(text);
  const mon = snapshot.pokemons[0];
  const byId = new Map(snapshot.tags.map((tag) => [tag.id, tag.name]));

  expect(mon?.id).toBe('3000000000000000001');
  expect(mon?.pokemonTagIds).toEqual(['5000000000000000003', '123']);

  // Both the long tag id and the short one meet their tag through the string-keyed map.
  expect(mon?.pokemonTagIds.map((id) => byId.get(id))).toEqual(['Keepers', 'Short']);

  // A cell's sign is kept, and the 0 for none is a string as well.
  expect(snapshot.pokemons.map(({ capturedS2CellId }) => capturedS2CellId)).toEqual(['-8520150126091560319', '0']);

  // CP and a 13-digit timestamp are not id fields, so they stay numbers.
  expect(mon?.cp).toBe(1234);
  expect((mon as unknown as { creationTimeMs: number }).creationTimeMs).toBe(1_600_000_000_123);
});

test('parseSnapshot still returns string ids, and tags and teams that meet their Pokémon, when the reviver gets no context', () => {
  // A browser without JSON source-text access calls the reviver with two arguments. Dropping the third from the pinned
  // runtime's call stands in for one: the id and the tag id are strings all the same, so the validator and the tag
  // lookup behave as they do with the source text to hand. A battle team's ids stay numbers, which `rowsOf` looks up.
  const parse = JSON.parse.bind(JSON);
  const spy = vi
    .spyOn(JSON, 'parse')
    .mockImplementation((text, reviver) =>
      parse(text, reviver === undefined ? undefined : (key, value) => reviver.call(undefined, key, value)),
    );

  try {
    const snapshot = parseSnapshot(
      '{"pokemons":[{"id":123,"isEgg":false,"cp":1234,"creationTimeMs":1600000000123,' +
        '"pokemonTagIds":[456],"pokemonDisplay":null,"capturedS2CellId":-8520150126091560319}],' +
        '"tags":[{"id":"456","name":"Short"}]}',
    );
    const mon = snapshot.pokemons[0];
    const byId = new Map(snapshot.tags.map((tag) => [tag.id, tag.name]));

    expect(mon?.id).toBe('123');
    expect(mon?.pokemonTagIds.map((id) => byId.get(id))).toEqual(['Short']);

    // Rounded, and near enough to still be in New York.
    expect(mon?.capturedS2CellId).toBe('-8520150126091560000');
    expect(countryOf(mon?.capturedS2CellId)).toBe('United States');

    const party = { name: 'Bubbles', combatLeagueId: 'COMBAT_LEAGUE_DEFAULT_GREAT', ids: [123] };
    const text = JSON.stringify({
      ...SNAPSHOT,
      pokemons: SNAPSHOT.pokemons.slice(0, 1).map((one) => ({ ...one, id: 123 })),
      account: { playerPreferences: { battleParties: { battleParties: [party] } } },
    });

    expect(rowsOf(parseSnapshot(text), DATA)[0]?.teams).toEqual([{ league: 'Great League', name: 'Bubbles' }]);
  } finally {
    spy.mockRestore();
  }
});

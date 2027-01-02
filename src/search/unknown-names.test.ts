/**
 * Which names in a search the page says are no Pokémon's. A name is the reader's own to choose, so the mistake to fear
 * is the note on one that is right: a species, part of its name, a move, a tag or a nickname.
 */

import { expect, test } from 'vitest';

import { all, any, named, treeOf } from '../testing/search.js';
import { SPECIES_NAMES } from './species.js';
import { unknownNames } from './unknown-names.js';

const QUIET = { names: [], family: false, unjoined: [] };

/** What is said of a typed search, without what is not. */
function said(query: string, rows?: Parameters<typeof unknownNames>[1]) {
  const { names, family, unjoined } = unknownNames(treeOf(query), rows);

  return { ...(names.length > 0 && { names }), ...(family && { family }), ...(unjoined.length > 0 && { unjoined }) };
}

test('a name no Pokémon has is found, wherever it is in the search and once however often', () => {
  expect(said('pikchu')).toEqual({ names: ['pikchu'] });
  expect(said('shiny & (!Shinny, (pikchu & lucky)), pikchu')).toEqual({ names: ['Shinny', 'pikchu'] });
  expect(said('Pikchu, pikchu, Shiny Legendary, shiny legendary')).toEqual({
    names: ['pikchu'],
    unjoined: ['shiny & legendary'],
  });
  expect(said('cp>1500')).toEqual({ names: ['cp>1500'] });
});

test('a family no Pokémon has is told apart, a `+` finding neither a nickname nor a tag', () => {
  expect(said('+pikchu')).toEqual({ names: ['pikchu'], family: true });
  expect(said('pikchu, +pikchu')).toEqual({ names: ['pikchu'], family: true });
  expect(said('+keepers', [{ nickname: 'Keepers', tags: ['Keepers'] }])).toEqual({ names: ['keepers'], family: true });
});

test('so is a name in `family(…)` or `species(…)` that no Pokémon has, and in quotes one that is not a whole name', () => {
  for (const name of ['pikchu', '25', 'alolan vulpix', 'shiny pikachu']) {
    for (const asks of ['family', 'species']) {
      expect(said(`shiny, !${asks}(${name})`), `${asks}(${name})`).toEqual({ names: [name], family: true });
    }
  }

  expect(said('pikchu, family(Pikchu)')).toEqual({ names: ['Pikchu'], family: true });
  expect(said('family(keepers)', [{ nickname: 'Keepers', tags: ['Keepers'] }])).toEqual({
    names: ['keepers'],
    family: true,
  });

  expect(said('family("pik")')).toEqual({ names: ['pik'], family: true });

  for (const query of ['family(pik)', 'species(saur)', 'family("mr. mime")', 'species("Flabebe")']) {
    expect(said(query), query).toEqual({});
  }
});

test('terms with only a space between them are found with the `&` put in, and not as a name as well', () => {
  expect(said('shiny legendary')).toEqual({ unjoined: ['shiny & legendary'] });
  expect(said('shiny  cp1500- 1-151, lucky')).toEqual({ unjoined: ['shiny & cp1500- & 1-151'] });
  expect(said('!shiny legendary')).toEqual({ unjoined: ['!(shiny & legendary)'] });
  expect(said('!(shiny legendary)')).toEqual({ unjoined: ['!(shiny & legendary)'] });
});

test('so is a species beside a term, but not two species, nor a number that may be part of a nickname', () => {
  expect(said('shadow Mewtwo')).toEqual({ unjoined: ['shadow & Mewtwo'] });
  expect(said('mega charizard')).toEqual({ unjoined: ['mega & charizard'] });
  expect(said('+ho-oh shiny')).toEqual({ unjoined: ['+ho-oh & shiny'] });

  for (const name of ['pikachu raichu', 'shiny pikachu raichu', 'shadow 96', 'mewtwo 100', 'shiny pikchu']) {
    expect(said(name)).toEqual({ names: [name] });
  }
});

test('a word the list finds a term by is said as that term, beside a species of one word or more', () => {
  for (const [query, joined] of [
    ['Alolan Vulpix', 'alola & Vulpix'],
    ['galarian slowpoke', 'galar & slowpoke'],
    ['hisuian zorua', 'hisui & zorua'],
    ['paldean wooper', 'paldea & wooper'],
    ['shiny galarian mr. mime', 'shiny & galar & mr. mime'],
    ['hundo pikachu', '4* & pikachu'],
    ['!alolan vulpix', '!(alola & vulpix)'],
  ] as const) {
    expect(said(query), query).toEqual({ unjoined: [joined] });
  }

  // On its own there is nothing to put an `&` between, and it may be a nickname.
  expect(said('alolan & vulpix')).toEqual({ names: ['alolan'] });
  expect(said('alolan vulpix', [{ nickname: 'Alolan Vulpix', tags: [] }])).toEqual({});
  expect(said('mr. shiny mime, alolan pikchu')).toEqual({ names: ['mr. shiny mime', 'alolan pikchu'] });
});

test('nothing is said of a species, part of one, a term, a move or a tag', () => {
  const quiet =
    'pikachu pika saur koko oh mrmime mrmi flabebe +pikachu +saur shiny @1hydro #keep #shiny cp1500- 25 ☆☆'.split(' ');

  for (const query of [...quiet, 'mr. mime', '@hydro pump', '#keep shiny', 'nickname(pikchu)', 'filter(pikchu)']) {
    expect(said(query), query).toEqual({});
  }

  // A link can hold a term as a name, which the game reads as the term.
  expect(unknownNames(all(named('fire'), any(named('4*'), named('cp1500-'))))).toEqual(QUIET);
  expect(unknownNames(all())).toEqual(QUIET);
});

test('a name the game reads as a span is left to the note that says so', () => {
  expect(said('counter, dynamaxed, megaman')).toEqual({ names: ['megaman'] });
});

test('nothing is said of any species the list offers, nor of its family', () => {
  const names = SPECIES_NAMES.flatMap((name) => [name, `+${name.toLowerCase()}`]);

  expect(names.length).toBeGreaterThan(0);
  expect(unknownNames(all(...names.map((name) => named(name))))).toEqual(QUIET);
});

test('nothing is said of the start of a nickname in the open export or the whole of a tag there', () => {
  const rows = [
    ...['Beefy', 'Shiny Legendary', 'ボス', '★Keep', 'José'].map((nickname) => ({ nickname, tags: [] })),
    { nickname: null, tags: ['Raid Team'] },
  ];

  for (const query of ['bee', 'BEEFY', 'shiny leg', 'shiny legendary', 'ボ', '★keep', 'josé', 'raid team']) {
    expect(said(query, rows), query).toEqual({});
  }

  // A tag is found by its whole name alone, and a nickname by its start.
  expect(said('raid te, eefy', rows)).toEqual({ names: ['raid te', 'eefy'] });

  // Both as written, so these find nothing in the results either.
  expect(said('keep, jose, raidteam', rows)).toEqual({ names: ['keep', 'jose', 'raidteam'] });
});

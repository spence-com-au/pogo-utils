/**
 * What the page composes: the clauses joined into a string, when Copy is on for it, and what each built-in filter comes
 * to.
 */

import { expect, test } from 'vitest';

import { all, any, named, yes } from '../testing/search.js';
import { compose, copiesAs, current, layoutOf } from '../testing/with-built-ins.js';
import { emptyState, type State } from './link.js';
import { copyable } from './query.js';
import { builtInTree } from './references.js';
import { BUILT_IN_FILTERS } from './terms.js';
import { isGroup, type Node } from './tree.js';

/** A state as the page would have it, with only the part a test is about spelled out. */
const state = (tree: Node, optimise = false): State => ({ ...emptyState(), tree, optimise });

test('the clauses of the tree, joined, are the string', () => {
  // One `&` between clauses and nothing else: in-game search is a conjunction, and an arrangement in this form is
  // a list of its terms.
  expect(compose(state(all(yes('shiny')))).query).toBe('shiny');
  expect(compose(state(all(yes('shiny'), yes('lucky')))).query).toBe('shiny & lucky');
  expect(compose(state(all(yes('shiny'), any(yes('fire'), yes('water'))))).query).toBe('shiny & fire,water');

  const spread = compose(state(any(all(named('pikachu'), yes('shiny')), all(named('pumpkaboo'), yes('xxl')))));

  // A shiny Pikachu or an XXL Pumpkaboo, as the four clauses the game will take for it.
  expect(spread.query).toBe('pikachu,pumpkaboo & pikachu,xxl & shiny,pumpkaboo & shiny,xxl');
  expect(spread.clauses).toBe(4);
});

test('Compact writes the clauses with no spaces between them', () => {
  expect(compose(state(all(yes('shiny'), any(yes('fire'), yes('water'))), true)).query).toBe('shiny&fire,water');
});

test('an empty layout composes nothing', () => {
  expect(compose(emptyState()).query).toBe('');
  expect(compose(state(all(any(), all()))).query).toBe('');
});

test('a comma binds tighter than an ampersand, which is the one thing the string is read against', () => {
  /*
   * Stated rather than proved — Niantic's list never combines the two operators in an example — and the page does not
   * warn about it, a warning that would be on for every arrangement holding an `any` being furniture. So it is pinned
   * here instead: an `any` nested in the root composes one clause of alternatives, and that is only the search the
   * layout drew if the comma binds first.
   */
  expect(compose(state(all(yes('shiny'), any(yes('fire'), yes('water'))))).query).toBe('shiny & fire,water');
  expect(compose(state(all(yes('shiny'), yes('lucky')))).query).toBe('shiny & lucky');
  expect(compose(state(any(yes('fire'), yes('water')))).query).toBe('fire,water');
});

test('`copiesAs` is what Copy writes for typed text, and nothing where Copy is off', () => {
  expect(copiesAs('iv(37-45)')).toBe('3*,4*');
  expect(copiesAs('shiny&(fire,water)')).toBe('shiny & fire,water');

  // A function the game has no search for, and text that does not read, both leave Copy off.
  expect(copiesAs('species(saur)')).toBeNull();
  expect(copiesAs('shiny&(fire')).toBeNull();
  expect(copiesAs('')).toBeNull();
});

test('Copy is on only for a string that composes and holds nothing only the export can answer', () => {
  const at = (
    query: string,
    error: string | null = null,
    localOnly: readonly string[] = [],
    unknown: readonly string[] = [],
  ) => copyable({ query, error, localOnly, unknown });

  expect(at('shiny')).toBe(true);
  expect(at('')).toBe(false);
  expect(at('shiny', 'too wide')).toBe(false);
  expect(at('species(saur)', null, ['species(saur)'])).toBe(false);
  expect(at('filter(Mine)', null, [], ['Mine'])).toBe(false);
});

test('a query too wide to write says so and composes nothing', () => {
  const wide = any(...Array.from({ length: 11 }, (_, at) => all(named(`a${at}`), named(`b${at}`))));
  const broken = compose(state(wide));

  expect(broken.query).toBe('');
  expect(broken.error).not.toBeNull();
  expect(compose(state(all(yes('shiny')))).error).toBeNull();
});

test('a built-in filter composes its query, or the clauses its brackets come to, with names only where it means them', () => {
  /*
   * Composing it back makes the string in `terms.js` the search the phone is sent. It cannot catch a misspelt term,
   * which reads as a name pill and writes back as typed, so `0atack` would pass that half: the names are pinned too,
   * and a new built-in filter fails here until its names are listed.
   */
  const meant: Record<string, readonly string[]> = {
    allpokemon: [],
    apex: ['lugia', 'ho-oh'],
    legacymoves: [
      'pikachu',
      '@grass knot',
      'grimer',
      'muk',
      'koffing',
      'weezing',
      '@1acid',
      'chansey',
      '@psybeam',
      'staryu',
      'starmie',
      'porygon',
      'pichu',
      '@quick attack',
      'shedinja',
      '@bite',
      'beldum',
      '@struggle',
      'dialga',
      '@roar of time',
      'palkia',
      '@spacial rend',
      'tornadus',
      '@bleakwind storm',
      'thundurus',
      '@wildbolt storm',
      'landorus',
      '@sandsear storm',
      'pawmi',
      '@brick break',
    ],
    nundo: [],
    specialmoves: ['@return', '@frustration', '@1special', '@2special', '@3special', 'smeargle'],
    tradeable: ['zygarde', 'eternatus', 'meltan', 'melmetal'],
  };

  /*
   * A built-in filter written with brackets the game has none of, and the clauses it goes out as. Legacy moves is the
   * species it names, then each of them ruled out unless it holds its move. Pinned to the character, so a string the
   * reader pastes cannot grow for nothing.
   */
  const species =
    'pikachu,grimer,muk,koffing,weezing,chansey,staryu,starmie,porygon,pichu,shedinja,beldum,dialga,palkia';
  const sent: Record<string, string> = {
    legacymoves: [
      `${species},tornadus,thundurus,landorus,pawmi`,
      '!pikachu,@grass knot',
      '!grimer,@1acid',
      '!muk,@1acid',
      '!koffing,@1acid',
      '!weezing,@1acid',
      '!chansey,@psybeam',
      '!staryu,@quick attack',
      '!starmie,@quick attack',
      '!porygon,@quick attack',
      '!pichu,@quick attack',
      '!shedinja,@bite',
      '!beldum,@struggle',
      '!dialga,@roar of time',
      '!palkia,@spacial rend',
      '!tornadus,@bleakwind storm',
      '!thundurus,@wildbolt storm',
      '!landorus,@sandsear storm',
      '!pawmi,@brick break',
    ].join(' & '),
    specialmoves: [
      '@special',
      '!@return,@1special,@2special',
      '!@return,@1special,@3special',
      '!@frustration,@1special,@2special',
      '!@frustration,@1special,@3special',
      '!smeargle',
    ].join(' & '),
  };

  /*
   * And what Compact sends, each species as its dex number where that is no longer. Two keep a name: `porygon` reaches
   * Porygon2 and Porygon-Z as well, so `pory` is shorter than the three numbers, and `muk` is inside Pyukumuku's name,
   * a reading `dexOf` will not guess at. The pairs are shortened before they are written by species, so a move's
   * numbers run together over the gaps no other pair names, `!88-110` beside `@1acid`.
   */
  const compact: Record<string, string> = {
    allpokemon: '',
    apex: '249-250&shadow,purified&research',
    legacymoves: [
      '25,88,109-110,muk,113,120-121,172,pory,292,374,483,484,641,642,645,921',
      '!25,@grass knot',
      '!88-110,@1acid',
      '!muk,@1acid',
      '!113,@psybeam',
      '!120-172,@quick attack',
      '!pory,@quick attack',
      '!292,@bite',
      '!374,@struggle',
      '!483,@roar of time',
      '!484,@spacial rend',
      '!641,@bleakwind storm',
      '!642,@wildbolt storm',
      '!645,@sandsear storm',
      '!921,@brick break',
    ].join('&'),
    nundo: '0attack&0defense&0hp',
    specialmoves: [
      '@special',
      '!@return,@1special,@2special',
      '!@return,@1special,@3special',
      '!@frustration,@1special,@2special',
      '!@frustration,@1special,@3special',
      '!sme',
    ].join('&'),
    tradeable: '!shadow&!traded&!zy&!ete&!mythical,808-809',
  };
  const nameTexts = (node: Node): string[] =>
    isGroup(node) ? node.parts.flatMap(nameTexts) : node.kind === 'name' ? [node.text] : [];
  expect(BUILT_IN_FILTERS.map(({ id }) => id)).toEqual(Object.keys(meant));
  expect(BUILT_IN_FILTERS.map(({ id }) => id)).toEqual(Object.keys(compact));

  for (const builtIn of BUILT_IN_FILTERS) {
    const tree = builtInTree(builtIn);

    expect(compose(state(tree)).query, builtIn.label).toBe(sent[builtIn.id] ?? builtIn.query);
    expect(current(state(layoutOf(tree), true)).query, builtIn.label).toBe(compact[builtIn.id]);
    expect(nameTexts(tree), builtIn.label).toEqual(meant[builtIn.id]);
  }
});

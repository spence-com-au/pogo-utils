/**
 * What the Search box offers as a reader types, and what taking a row does to the text — read as the page reads it,
 * the word at a caret first and the row taken in its place after.
 */

import { expect, test } from 'vitest';

import { formWords } from '../pokemon/forms.js';
import { fold } from '../pokemon/names.js';
import { formShown } from '../pokemon/variants.js';
import { ATOMS } from './atoms.js';
import {
  awaiting,
  browse,
  completions,
  finished,
  footerHelp,
  helpAt,
  hint,
  joined,
  joinerAt,
  joinerFor,
  joinerPast,
  keptBy,
  kindHelp,
  numberAfter,
  offers,
  ownedBy,
  possible,
  readBox,
  restOf,
  speltOut,
  startsClause,
  stepped,
  steppedOver,
  stillWaits,
  tabbed,
  taken,
  tints,
  waitingAfter,
  whyChanged,
  whyLeftOut,
  wordAt,
  type Completion,
  type Owned,
} from './complete.js';
import { inForm, startsWord, text as textNeedle } from './kinds.js';
import { PUNCTUATION, read } from './parse.js';
import { SPECIES_NAMES } from './species.js';
import { CATEGORIES, IDS_BY_TERM, RANGES, TERMS_BY_ID } from './terms.js';
import { arranged, isGroup, leafText, spanned } from './tree.js';
import { GROUP_FIELDS } from './view.js';
import { JUDGE, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { keys as linkSort, treeOf } from '../testing/search.js';
import { copiesAs } from '../testing/with-built-ins.js';
import { type Row } from '../inventory/snapshot.mts';
import { NAMES } from '../inventory/country.mts';

/** The rows a word is offered, as what each writes. */
const writes = (typed: string) => completions(typed).map((row) => row.writes);

/**
 * Every row of every kind, which is the whole catalogue: what a reader can reach without typing a letter. A kind of one
 * row is that row in the list of kinds, rather than a row opening it.
 */
const catalogue = () => browse('').flatMap((kind) => (kind.opens === undefined ? [kind] : browse(kind.opens).slice(1)));

/** What an export with nothing in it holds, for a test the export plays no part in. */
const NOTHING: Owned = {};

/** Whether a row writes an exact value, which an atom offers under a name its plain value would find others by. */
const isExact = (row: Completion) => row.writes.startsWith('"');

/** Every row the caret is offered, which `|` marks in `text`, as the page asks for them. */
function everyAt(text: string, owned = NOTHING) {
  const caret = text.indexOf('|');

  return offers(wordAt(text.replace('|', ''), caret), owned, true);
}

/** The rows the caret is offered but the exact ones, which the tests of what an atom offers are not about. */
const offeredAt = (text: string, owned = NOTHING) => everyAt(text, owned).filter((row) => !isExact(row));

/**
 * The text after the row writing `chosen` is taken at the caret, which `|` marks in `text`. A word not yet started is
 * offered the kinds, so its row is the one in whichever kind holds it.
 */
function take(text: string, chosen: string, owned = NOTHING) {
  const caret = text.indexOf('|');
  const bare = text.replace('|', '');
  const word = wordAt(bare, caret);
  const rows = word === null ? [] : [...offers(word, owned, true), ...(word.typed.trim() === '' ? catalogue() : [])];
  const row = rows.find((one) => one.writes === chosen);

  if (!word || !row) {
    throw new Error(`${chosen} is not offered at ${text}`);
  }

  const after = taken(bare, word, row);

  return `${after.text.slice(0, after.caret)}|${after.text.slice(after.caret)}`;
}

test('a word not yet started is offered a row for each kind, each opening the rows of that kind', () => {
  const kinds = completions('');

  expect(kinds.map((row) => row.label).slice(0, 3)).toEqual(['Status', 'Type', 'Weak to']);
  expect(kinds.map((row) => row.label)).toEqual(expect.arrayContaining(['Type', 'Ranges', 'Move slots']));
  expect(
    kinds.filter((row) => row.opens !== undefined).every((row) => row.writes === '' && row.opens === row.label),
  ).toBe(true);

  // A kind names its first few rows, trailing off where there are more.
  expect(kinds.find((row) => row.label === 'Status')?.note).toBe('Shiny, Lucky, Costume…');
  expect(kinds.find((row) => row.label === 'Team GO Rocket')?.note).toBe('Shadow, Purified');

  // A kind's rows are headed by the row back to the kinds.
  expect(browse('Team GO Rocket').map((row) => [row.label, row.opens])).toEqual([
    ['All terms', ''],
    ['Shadow', undefined],
    ['Purified', undefined],
  ]);
  expect(browse('')).toEqual(kinds);
});

test('a kind that is no category follows the category it reads with, and the filter closes the list', () => {
  const kinds = browse('').map((row) => row.label);
  const from = (kind: string, count: number) => kinds.slice(kinds.indexOf(kind), kinds.indexOf(kind) + count);

  expect(from('Appraisal', 3)).toEqual(['Appraisal', 'Ranges', 'Buddy Level']);
  expect(from('Moves', 3)).toEqual(['Moves', 'Move type', 'Move slots']);
  expect(kinds.at(-1)).toBe('Search Filter');
});

test('a kind of one row is offered as that row, with nothing to open', () => {
  const filter = browse('').find((row) => row.writes === 'filter()');

  expect(filter).toMatchObject({ label: 'Search Filter', kind: 'Filters', caret: 'filter('.length });
  expect(filter?.opens).toBeUndefined();
  expect(take('shiny & |', 'filter()')).toBe('shiny & filter(|)');

  // Every kind still opened holds more than one row.
  for (const kind of browse('').filter((row) => row.opens !== undefined)) {
    expect(browse(kind.opens ?? '').length, kind.label).toBeGreaterThan(2);
  }
});

test('a word is offered under one kind only, a range going with the terms or levels it shares a word with', () => {
  const kinds = browse('').map((row) => row.opens ?? '');

  expect(browse('Buddy Level').map((row) => row.writes)).toEqual([
    '',
    'buddy',
    'buddy0',
    'buddy1',
    'buddy2',
    'buddy3',
    'buddy4',
    'buddy5',
  ]);
  expect(browse('Mega and Max').map((row) => row.writes)).toEqual([
    '',
    'megaevolve',
    'dynamax',
    'gigantamax',
    'mega',
    'dynamax',
    'gigantamax',
    'maxmove',
    'maxguard',
    'maxspirit',
  ]);

  /*
   * Each word the game reads, a level's without its number, under one kind. The atoms are left out: a `costume()` is
   * not the game's `costume`, though it is filed beside it.
   */
  const homes = new Map<string, Set<string>>();

  for (const kind of kinds) {
    const games = browse(kind)
      .slice(1)
      .filter((row) => !row.writes.endsWith('()'));

    for (const row of games) {
      const word = row.writes.replace(/\d+$/u, '');

      homes.set(word, (homes.get(word) ?? new Set()).add(kind));
    }
  }

  expect([...homes].filter(([, under]) => under.size > 1)).toEqual([]);
});

test('the kinds go by what is searched for most and what reads together', () => {
  expect(browse('').map((row) => row.label)).toEqual([
    'Status',
    'Type',
    'Weak to',
    'Strong against',
    'Rarity',
    'Team GO Rocket',
    'Appraisal',
    'Ranges',
    'Buddy Level',
    'Evolution',
    'Mega and Max',
    'Moves',
    'Move type',
    'Move slots',
    'Origin',
    'Background',
    'Favourites and Tags',
    'Region',
    'Generation',
    'Gender',
    'Size',
    'Search Filter',
  ]);
});

test("a word begun is offered the game's terms ahead of a range or a slot matching it as well", () => {
  // The list of kinds moves the ranges and slots up beside their categories; a word's matches keep them behind the
  // terms.
  expect(writes('bu')[0]).toBe('bug');
  expect(writes('fi').slice(0, 2)).toEqual(['fire', 'fighting']);
});

test('the kinds between them hold every term, range, atom, named level and move slot', () => {
  const offered = new Set(catalogue().map((row) => row.writes));

  for (const { term } of TERMS_BY_ID.values()) {
    expect(offered).toContain(term);
  }

  for (const name of ATOMS.keys()) {
    expect(offered).toContain(`${name}()`);
  }

  expect(offered).toContain('cp');
  expect(offered).toContain('attack');
  expect(offered).toContain('buddy3');
  expect(offered).toContain('@4');
});

test('no two rows share a kind and a label, which is what the list tells them apart by', () => {
  /*
   * Not what they write: the HP range and the HP IV range both write `hp`, the one with the caret after it and the
   * other before. A pair the page keys two rows alike by would draw one of them in the other's place.
   */
  for (const rows of [...['', 'hp', 'dra', 'bud', 'a'].map((typed) => completions(typed)), catalogue()]) {
    const keys = rows.map((row) => `${row.kind}:${row.label}`);

    expect(keys.filter((key, at) => keys.indexOf(key) !== at)).toEqual([]);
  }

  expect(completions('hp').filter((row) => row.writes === 'hp')).toHaveLength(2);
});

test('the rows leading with the word come first, then the species, then the rest', () => {
  expect(writes('dra').slice(0, 6)).toEqual(['dragon', '<dragon', '>dragon', '@dragon', 'dratini', '+dratini']);

  // A term typed whole goes ahead of what else starts with it, as Country Caught does with `count`.
  expect(writes('count').slice(0, 2)).toEqual(['count', 'country()']);

  // Mega Level is only the start of a term, so it waits behind the two that are whole.
  expect(writes('mega').slice(0, 3)).toEqual(['megaevolve', 'megaraid', 'mega']);
  expect(writes('rock').slice(0, 2)).toEqual(['rock', 'rocket']);

  // A text that starts with the word goes ahead of one with a later word that does.
  expect(writes('a').slice(0, 2)).toEqual(['adventureeffect', 'background']);

  // Only what nothing better fills the list with is found inside a word: `background` reaches the two backdrops whose
  // terms end in it, and `ch` offers species rather than Psychic. The kind itself writes nothing.
  expect(writes('background')).toEqual([
    'background',
    'background()',
    '',
    'locationbackground',
    'specialbackground',
    'profilebackground',
  ]);
  expect(writes('ch')).not.toContain('psychic');
});

test('the first word of a name goes ahead of a later one, for a Pokémon and a term alike', () => {
  // The charged moves have the letters at the start of a later word, which goes ahead of the end of Chimchar.
  expect(writes('char').slice(0, 4)).toEqual(['charmander', '+charmander', 'charmeleon', 'charizard']);
  expect(writes('char').slice(-2)).toEqual(['@3move', '@2']);

  // Remoraid only has inside its name what the kinds of raid have as a word.
  expect(writes('raid')).toEqual(['raid', 'remoteraid', 'exraid', 'megaraid', 'primalraid', 'remoraid', '+remoraid']);

  // Unknown answers to the game's `genderunknown`, which its label does not say, as the kind's does.
  expect(writes('gen')[0]).toBe('1-151');
  expect(writes('gend').slice(0, 2)).toEqual(['', 'genderunknown']);
});

test('a kind is offered once its name is typed, or the start of a word in it, to open its rows', () => {
  const opened = (typed: string) => completions(typed).flatMap(({ opens }) => (opens === undefined ? [] : [opens]));
  const kinds = browse('').filter(({ opens }) => opens !== undefined);

  for (const kind of kinds) {
    expect(completions(kind.label), kind.label).toContainEqual(kind);
  }

  expect(completions('region')).toEqual([kinds.find(({ label }) => label === 'Region')]);
  expect(opened('mo')).toEqual(['Moves', 'Move type', 'Move slots']);
  expect(opened('slot')).toEqual(['Move slots']);

  // Not by the inside of a word, nor by a single letter.
  expect(opened('ender')).toEqual([]);
  expect(opened('m')).toEqual([]);
});

test('a filter, a costume and a form are offered by name, each as the atom that finds it', () => {
  const owned: Owned = {
    // One of the reader's own can share its name with one of the site's.
    filter: ['Fall costumes', 'Tradeable', 'tradeable'],
    costume: ['Fall 2022', 'Holiday 2016'],
    form: ['Meadow', 'Plant', 'Fallen'],
    shown: new Map([['Plant', new Set(['Plant Cloak'])]]),
  };
  const offered = (typed: string) => completions(typed, owned).map((row) => [row.writes, row.label, row.note]);

  expect(offered('tradeable')).toEqual([['filter(Tradeable)', 'Tradeable', 'Filter']]);
  expect(offered('fall 2022')).toEqual([['costume(Fall 2022)', 'Fall 2022', 'Costume']]);
  expect(offered('meadow')).toEqual([['form(Meadow)', 'Meadow', 'Form']]);
  expect(offered('plant cloak')).toEqual([['form(Plant)', 'Plant', 'Form']]);
  expect(offered('fall')).toEqual([
    ['filter(Fall costumes)', 'Fall costumes', 'Filter'],
    ['costume(Fall 2022)', 'Fall 2022', 'Costume'],
    ['form(Fallen)', 'Fallen', 'Form'],
  ]);

  // Behind the terms and the species that start with the word, and ahead of what has it further in.
  expect(completions('trad', owned).map((row) => row.writes)).toEqual([
    'tradeevolve',
    'traded',
    'filter(Tradeable)',
    '#remote trade',
  ]);

  // By any name one is offered by between its brackets, as Day Scarf is by GO Fest 2024, and as near as that name is.
  const worn = { ...owned, filter: ['Old GO Fest', 'My plant cloak', 'Best Alolan'], costume: ['Day Scarf'] };
  const written = (typed: string) => completions(typed, worn).map((row) => row.writes);

  expect(written('go fest')).toEqual(['costume(Day Scarf)', 'filter(Old GO Fest)']);
  expect(written('plant cloak')).toEqual(['form(Plant)', 'filter(My plant cloak)']);
  expect(completions('alolan', { ...worn, form: ['Alolan'] }).map((row) => row.writes)).toEqual([
    'alola',
    'form(Alolan)',
    'filter(Best Alolan)',
  ]);

  // The year of a costume is a dex number typed alone, and a mark asks for something else.
  for (const typed of ['2016', '1-2016', 'f', '+fall', '#fall', '@fall']) {
    expect(
      offered(typed).filter(([, , note]) => ['Filter', 'Costume', 'Form'].includes(note ?? '')),
      typed,
    ).toEqual([]);
  }
});

test('a word begun is offered a few rows at most, each saying its kind beside it', () => {
  for (const typed of ['s', 'a', '@', 'ch', '<']) {
    expect(completions(typed).length, typed).toBeLessThanOrEqual(8);
  }

  expect(completions('dra').map((row) => row.note)).toEqual([
    'Type',
    'Weak to',
    'Strong against',
    'Move type',
    'Pokémon',
    'Pokémon',
    'Pokémon',
    'Pokémon',
  ]);
});

test('a term is found by a word it answers to as well as by its label', () => {
  expect(writes('alolan')).toContain('alola');
  expect(writes('Alolan')).toContain('alola');
});

test('the words players have for 15/15/15, Dynamax and Gigantamax offer the term, and 100 offers no star rating', () => {
  const words = { hundo: '4*', perfect: '4*', dmax: 'dynamax', gmax: 'gigantamax' };

  for (const [word, term] of Object.entries(words)) {
    expect(writes(word)).toEqual([term]);
  }

  expect(writes('100')).not.toContain('4*');
});

test('a named level is found by its name and writes its number', () => {
  expect(writes('great')).toContain('buddy3');
  expect(completions('great').find((row) => row.writes === 'buddy3')).toMatchObject({ label: 'Great Buddy' });
});

test('a named level typed as its number is offered its name, and the levels above it', () => {
  const named = (typed: string) => completions(typed).map(({ writes: wrote, label }) => [wrote, label]);

  expect(named('buddy4')).toEqual([
    ['buddy4', 'Ultra Buddy'],
    ['buddy4-', 'Ultra Buddy or better'],
  ]);
  expect(named('buddy5')).toEqual([['buddy5', 'Best Buddy']]);
});

test('a span of named levels is offered by their names', () => {
  const named = (typed: string) => completions(typed).map(({ writes: wrote, label }) => [wrote, label]);

  expect(named('buddy4-')).toEqual([['buddy4-', 'Ultra Buddy or better']]);
  expect(named('buddy-3')).toEqual([['buddy-3', 'Great Buddy or lower']]);
  expect(named('buddy2-4')).toEqual([['buddy2-4', 'Good Buddy to Ultra Buddy']]);
  expect(named('buddy5-')).toEqual([['buddy5-', 'Best Buddy']]);

  // Read as the search box reads them: turned the right way up, and a nought after the dash opening the top.
  expect(named('buddy4-2')).toEqual([['buddy2-4', 'Good Buddy to Ultra Buddy']]);
  expect(named('buddy2-0')).toEqual([['buddy2-', 'Good Buddy or better']]);
  expect(named('buddy0-3')).toEqual([['buddy0-3', 'Great Buddy or lower']]);

  // Every Pokémon, a level that is its own row, or past the top: nothing to name.
  for (const typed of ['buddy0-', 'buddy-5', 'buddy0-5', 'buddy0-0', 'buddy-0', 'buddy4-4', 'buddy6']) {
    expect(named(typed).filter(([wrote]) => wrote !== 'buddy0')).toEqual([]);
  }

  // A range whose values the game does not name is left to its number.
  expect(named('candykm3-')).toEqual([]);
});

test('a move slot is found by what it is called', () => {
  expect(writes('fast')).toContain('@1');
  expect(writes('@')).toEqual(expect.arrayContaining(['@special', '@3move', '@fire']));
  expect(writes('@4')).toEqual(['@4']);
  expect(browse('Move slots').map((row) => row.writes)).toEqual(['', '@1', '@2', '@3', '@4']);
});

test('a name typed whole leads the values of an atom, and the rest keep their order', () => {
  const labels = (text: string, names?: Owned) => everyAt(text, names).map((row) => row.label);

  expect(labels('species(mew|')).toEqual(['Mew', 'Only "Mew"', 'Mewtwo']);
  expect(labels('family(mew|').slice(0, 1)).toEqual(['Mew']);
  expect(labels('species(pidgeot|')).toEqual(['Pidgeot', 'Only "Pidgeot"', 'Pidgeotto']);
  expect(labels('family(pidgeot|').slice(0, 1)).toEqual(['Pidgeot']);

  // Inside quotes as well, whether or not the second quote is typed.
  expect(labels('species("mew|')).toEqual(['Only "Mew"', 'Only "Mewtwo"']);
  expect(labels('species("mew"|')).toEqual(['Only "Mew"', 'Only "Mewtwo"']);

  // Told apart by the sign alone.
  expect(labels('species(nidoran♂|')).toEqual(['Nidoran♂', 'Nidoran♀']);
  expect(labels('family(nidoran♂|')).toEqual(['Nidoran♂', 'Nidoran♀']);

  // `☂` folds to nothing, which an empty box is, and is no name typed whole for that.
  const owned: Owned = { tag: ['Keepers', 'Keep', '☂', 'Best♀', 'Best♂'] };

  expect(labels('tag(|', owned).filter((label) => !label.startsWith('Only'))).toEqual(owned.tag);
  expect(labels('tag(keep|', owned)).toEqual(['Keep', 'Only "Keep"', 'Keepers']);
  expect(completions('#keep', owned).map((row) => row.label)).toEqual(['Keep', 'Keepers']);
  expect(completions('#best♂', owned).map((row) => row.label)).toEqual(['Best♂', 'Best♀']);
});

test('a sign typed alone is offered the names with that sign, not every name', () => {
  const owned: Owned = { nickname: ['Bee', 'Zed ☂'], tag: ['Keep', '☂ Rain'] };
  const labels = (text: string) =>
    everyAt(text, owned)
      .filter((row) => !isExact(row))
      .map((row) => row.label);

  expect(labels('nickname(☂|')).toEqual(['Zed ☂']);
  expect(labels('tag(☂|')).toEqual(['☂ Rain']);
  expect(labels('#☂|')).toEqual(['☂ Rain']);
  expect(labels('species(♀|')).toEqual(['Nidoran♀']);
  expect(everyAt('nickname("☂|', owned).map((row) => row.label)).toEqual(['Only "Zed ☂"']);

  expect(labels('nickname(~|')).toEqual([]);
  expect(labels('#~|')).toEqual([]);

  // Beside a letter it is left out of the comparison, and with nothing typed every name is offered.
  expect(labels('nickname(ze~|')).toEqual(['Zed ☂']);
  expect(labels('nickname(|')).toEqual(owned.nickname);
});

test('a word behind a `#` is offered the export’s tags, and one behind any mark but `+` no species', () => {
  const owned: Owned = { tag: ['Keepers', 'Remote Trade', 'PvP:Great'] };
  const written = (text: string) => everyAt(text, owned).map((row) => row.writes);

  expect(everyAt('#ke|', owned)).toEqual([{ writes: '#Keepers', label: 'Keepers', kind: 'Tag', note: 'Tag' }]);
  expect(take('shiny & !#ke|', '#Keepers', owned)).toBe('shiny & !#Keepers|');

  // A tag is written up to its punctuation, which no search can hold, and the row says that it finds more.
  expect(everyAt('#pvp|', owned)).toEqual([
    { writes: '#PvP', label: 'PvP:Great', kind: 'Tag', note: 'Tag', help: 'Finds every tag that starts with `PvP`.' },
  ]);

  // The tag that is a term is offered as the term alone, and one with nothing in front of its punctuation not at all.
  expect(written('#|')).toEqual(['#', '#remote trade', '#Keepers', '#PvP']);
  expect(everyAt('#best|', { tag: ['!Best', '"Best"'] }).map((row) => row.writes)).toEqual(['#"Best"']);

  // With no export open there is nothing to offer, and no Pokémon is offered in its place.
  expect(writes('#ke')).toEqual([]);
  expect(writes('@hyd')).toEqual([]);
  expect(writes('<dra')).toEqual(['<dragon']);
  expect(writes('>dra')).toEqual(['>dragon']);
});

test('a family row says what it adds to the species', () => {
  expect(completions('pika').find((row) => row.writes === '+pikachu')?.help).toBe(
    '`+pikachu` also matches its evolutions.',
  );
});

test('a term row carries its own help, else its category’s, and a range row says how to write a span', () => {
  const help = (typed: string) => completions(typed).find((row) => row.writes === typed)?.help;
  const appraisal = CATEGORIES.find((category) => category.id === 'appraisal');

  expect(appraisal?.help).toBeDefined();
  expect(help('4*')).toBe(appraisal?.help);
  expect(help('exraid')).toMatch(/finds nothing now/);
  expect(help('candyxl')).toMatch(/Best Buddy or Mega/);

  // The rows beside them, which a note on the category would have told of those instead.
  expect(help('traded')).toBeUndefined();
  expect(help('shiny')).toBeUndefined();

  expect(help('cp')).toMatch(/span/);
  expect(help('attack')).toMatch(/bars/);
});

test('every row that writes a whole search reads back as the pill it names', () => {
  /*
   * A range's own row writes its bare phrase for a reader to finish, an atom's row its empty atom wherever it is
   * filed and a slot row its mark, so none of them is a search yet. Everything else is text the box hands straight to
   * the parser, and a row reading back as anything but its own pill would put a different search in the layout than the
   * one the list said it would.
   */
  const whole = catalogue().filter((row) => row.caret === undefined && row.kind !== 'Move slots');

  for (const row of whole) {
    const { tree } = read(row.writes);
    const only = tree && isGroup(tree) ? tree.parts : [];

    expect(only, row.writes).toHaveLength(1);
    expect(only[0] && !isGroup(only[0]) ? leafText(only[0]) : null, row.writes).toBe(row.writes);
    expect(only[0]?.kind, row.writes).not.toBe('name');
  }
});

test('the word at the caret runs between two pieces of punctuation, the spaces either side left out', () => {
  expect(wordAt('shiny & dra', 11)).toEqual({ start: 8, end: 11, typed: 'dra' });
  expect(wordAt('shiny & dragon,water', 10)).toEqual({ start: 8, end: 14, typed: 'dr' });
  expect(wordAt('shiny & ', 8)).toEqual({ start: 8, end: 8, typed: '' });
  expect(wordAt('', 0)).toEqual({ start: 0, end: 0, typed: '' });
  expect(wordAt('!sh', 3)).toEqual({ start: 1, end: 3, typed: 'sh' });
});

test('a caret between an atom’s brackets is in its value, the atom’s commas being its own, and on its name in nothing', () => {
  const half = 'shiny & costume(go';
  const whole = 'costume(gofest, x) & dra';

  // Half typed, the value running to the end; and closed, the value running to its `)` past a comma inside it.
  expect(wordAt(half, half.length)).toEqual({ start: 16, end: 18, typed: 'go', atom: 'costume', closed: false });
  expect(wordAt(whole, 'costume(gofest, '.length)).toEqual({
    start: 8,
    end: 17,
    typed: 'gofest, ',
    atom: 'costume',
    closed: true,
  });
  expect(wordAt('iv()', 'iv('.length)).toEqual({ start: 3, end: 3, typed: '', atom: 'iv', closed: true });

  // On the name, and right behind the `)`, where another word could start.
  expect(wordAt(half, 'shiny & cost'.length)).toBeNull();
  expect(wordAt('iv()', 'iv()'.length)).toEqual({ start: 4, end: 4, typed: '' });

  // An atom never closed runs to the end of the text, so its value stops at the first punctuation, and past that the
  // caret is in no word.
  const open = 'species(pi  & shiny';

  expect(wordAt(open, 'species(pi'.length)).toEqual({ start: 8, end: 10, typed: 'pi', atom: 'species', closed: false });
  expect(wordAt(open, 'species(p'.length)).toEqual({ start: 8, end: 10, typed: 'p', atom: 'species', closed: false });
  expect(wordAt(open, open.length)).toBeNull();

  // Brackets inside a value nest: the atom closes at the `)` matching its own, so the value runs past the inner one.
  const nested = 'nickname(a(b)c) & dra';

  expect(wordAt(nested, 'nickname(a(b)'.length)).toEqual({
    start: 9,
    end: 14,
    typed: 'a(b)',
    atom: 'nickname',
    closed: true,
  });
  expect(wordAt(nested, nested.length)).toEqual({ start: 18, end: 21, typed: 'dra' });
  expect(wordAt('nickname(a(b)', 'nickname(a'.length)).toMatchObject({ atom: 'nickname', closed: false });

  // Once the atom is closed, the words around it are words again.
  expect(wordAt(whole, whole.length)).toEqual({ start: 21, end: 24, typed: 'dra' });
  expect(wordAt(half, 'shi'.length)).toEqual({ start: 0, end: 5, typed: 'shi' });
});

test('a row takes the place of the whole word, leaving what is around it', () => {
  expect(take('shiny & dra|', 'dragon')).toBe('shiny & dragon|');
  expect(take('shiny & dr|a,water', 'dragon')).toBe('shiny & dragon|,water');
  expect(take('!sh|', 'shiny')).toBe('!shiny|');
  expect(take('|', 'cp')).toBe('cp|');
});

test('an IV range leaves the caret in front of its phrase, where the span is typed', () => {
  expect(take('shiny & att|', 'attack')).toBe('shiny & |attack');
});

test('an atom’s row writes its empty atom with the caret between the brackets, and a value typed there reads', () => {
  const after = take('shiny & cost|', 'costume()');

  expect(after).toBe('shiny & costume(|)');
  expect(take('|', 'caught()')).toBe('caught(|)');

  const { tree } = read(after.replace('|', 'gofest'));

  expect(tree && isGroup(tree) ? tree.parts[1] : null).toMatchObject({
    kind: 'atom',
    name: 'costume',
    value: 'gofest',
  });
});

test('a typed word finds an atom’s row beside the term it shares letters with, which is left as it was', () => {
  const status = CATEGORIES.find((category) => category.id === 'status');

  expect(writes('cost')).toEqual(expect.arrayContaining(['costume', 'costume()']));
  expect(writes('iv')).toContain('iv()');
  expect(writes('lev')).toContain('level()');
  expect(completions('cost').find((row) => row.writes === 'costume')).toEqual({
    writes: 'costume',
    label: 'Costume',
    kind: status?.label,
    note: status?.label,
  });
});

test('an atom’s row carries its own label, sits with what it reads with, and says what goes between the brackets', () => {
  // Built apart from the rows, so an atom filed under a kind nothing else heads is caught.
  const kinds = new Set([...CATEGORIES.map((category) => category.label), 'Ranges', 'Filters']);
  const homes = catalogue().filter((row) => row.writes.endsWith('()'));

  for (const atom of ATOMS.values()) {
    const row = homes.find((one) => one.writes === `${atom.name}()`);

    expect(row, atom.name).toMatchObject({ label: atom.label, help: atom.rowHelp ?? atom.help });
    expect(kinds, atom.name).toContain(row?.kind);
  }

  // Each where a reader looking for it would open, whether or not the game can take it.
  const kindOf = (name: string) => homes.find((row) => row.writes === `${name}()`)?.kind;

  expect(kindOf('tag')).toBe('Favourites and Tags');
  expect(kindOf('nickname')).toBe('Favourites and Tags');
  expect(kindOf('family')).toBe('Evolution');
  expect(kindOf('costume')).toBe('Status');
  expect(kindOf('iv')).toBe('Ranges');
  expect(kindOf('level')).toBe('Ranges');
  expect(kindOf('ball')).toBe('Origin');
  expect(kindOf('background')).toBe('Background');
  expect(browse('Ranges').map((row) => row.writes)).toContain('stamina()');

  const help = (name: string) => ATOMS.get(name)?.help;

  expect(help('costume')).toMatch(/part of a name/);
  expect(help('filter')).toMatch(/whole name/);
  expect(help('filter')).not.toMatch(/part of a name/);
  expect(help('tag')).toMatch(/start of one/);
  expect(help('iv')).toMatch(/0 to 45/);
  expect(help('attack')).toMatch(/0 to 15/);
  expect(help('level')).toMatch(/1 to 51/);
  expect(help('caught')).toMatch(/\.\./);
});

test('a family atom is offered the species, as a species atom is', () => {
  expect(offeredAt('family(Pika|').map((row) => [row.label, row.writes])).toEqual([['Pikachu', 'pikachu)']]);
  expect(take('shiny & family(pika|', 'pikachu)')).toBe('shiny & family(pikachu)|');
});

test('a species atom is offered the species, and taking one closes the atom with the caret past it', () => {
  expect(offeredAt('species(Pika|').map((row) => [row.label, row.writes])).toEqual([['Pikachu', 'pikachu)']]);
  expect(take('shiny & species(Pika|', 'pikachu)')).toBe('shiny & species(pikachu)|');

  // An atom already closed keeps its `)`, the whole value swapped and the caret put past it all the same.
  expect(take('species(Pi|ka) & shiny', 'pikachu')).toBe('species(pikachu)| & shiny');

  // An atom never closed is closed, and the query after it kept.
  expect(take('species(pi| & shiny', 'pikachu)')).toBe('species(pikachu)| & shiny');
  expect(take('species(pi|ka,lucky', 'pikachu)')).toBe('species(pikachu)|,lucky');

  // The species and nothing else, a family being no name a species atom can find.
  expect(offeredAt('species(char|').map((row) => row.writes)).toEqual([
    'charmander)',
    'charmeleon)',
    'charizard)',
    'charjabug)',
    'charcadet)',
    'chimchar)',
  ]);

  // What a row writes reads back as the atom it says.
  const { tree } = read(take('species(pika|', 'pikachu)').replace('|', ''));

  expect(tree && isGroup(tree) ? tree.parts[0] : null).toMatchObject({
    kind: 'atom',
    name: 'species',
    value: 'pikachu',
  });
});

test('the atoms that look for a costume, a form, a nickname, a tag, a country, an event, a ball or a background are offered what the export holds', () => {
  const owned = ownedBy([
    {
      costume: ['Gofest 2026 Cap Red'],
      form: null,
      nickname: 'Great PvP',
      tags: ['Keepers'],
      country: 'Australia',
      events: ['gofest2026', 'gofest2026_tag'],
      ball: 'Great Ball',
      backgroundName: 'Season 19 2025',
    },
    {
      costume: ['Holiday 2022'],
      form: 'Alola',
      nickname: '',
      tags: ['Trade', 'Keepers'],
      country: 'United Kingdom',
      events: ['gofest2026'],
      ball: 'Poké Ball',
      backgroundName: 'Barcelona City Safari 2023',
    },
    {
      costume: ['Holiday 2022'],
      form: 'Alola',
      nickname: 'pvp: ultra',
      tags: [],
      country: 'United Kingdom',
      events: ['community_day_snivy_event_name'],
      ball: 'Poké Ball',
      backgroundName: 'Barcelona City Safari 2023',
    },
    {
      species: 'Giratina',
      dex: 487,
      costume: null,
      form: 'Origin',
      nickname: null,
      tags: ['PvP:Great'],
      country: null,
      events: [],
      ball: 'none',
      backgroundName: null,
    },
    {
      costume: null,
      form: null,
      nickname: null,
      tags: [],
      country: null,
      events: [],
      ball: null,
      backgroundName: null,
    },
  ] as unknown as Parameters<typeof ownedBy>[0]);

  // The one on the most Pokémon first, and an empty nickname is none, as are no ball and one past the table.
  expect(owned).toEqual({
    costume: ['Holiday 2022', 'GO Fest 2026 Cap Red'],
    form: ['Alolan', 'Origin'],
    shown: new Map([['Origin', new Set(['Origin Forme'])]]),
    nickname: ['Great PvP', 'pvp: ultra'],
    tag: ['Keepers', 'PvP:Great', 'Trade'],
    country: ['United Kingdom', 'Australia'],
    event: ['GO Fest 2026', 'Community Day Snivy'],
    ball: ['Poké Ball', 'Great Ball'],
    background: ['Barcelona City Safari 2023', 'Season 19 2025'],
  });

  // A background's name is written as the game master's, but for the brackets of a name made unique, which an atom
  // would end at.
  expect(take('background(bar|)', 'Barcelona City Safari 2023', owned)).toBe('background(Barcelona City Safari 2023)|');
  expect(take('background(18|)', 'Season 18 2025 #110', { background: ['Season 18 2025 (#110)'] })).toBe(
    'background(Season 18 2025 #110)|',
  );
  expect(read('background(Season 18 2025 #110)').error).toBeNull();

  // A ball is written as the export spells it, capitals and accent kept, which `ball(…)` folds away as it matches.
  expect(take('ball(po|)', 'Poké Ball', owned)).toBe('ball(Poké Ball)|');
  expect(take('ball(premier|)', 'Premier Ball', { ball: ['Premier Ball'] })).toBe('ball(Premier Ball)|');

  // An event is offered by its event title, two keys titled alike as one, found by the words a reader would type.
  expect(offeredAt('event(community d|', owned).map((row) => row.label)).toEqual(['Community Day Snivy']);
  expect(offeredAt('event(gofest 2026|', owned).map((row) => row.label)).toEqual(['GO Fest 2026']);
  expect(take('event(com|)', 'Community Day Snivy', owned)).toBe('event(Community Day Snivy)|');
  expect(everyAt('event("go|)', owned)).toMatchObject([{ label: 'Only "GO Fest 2026"', writes: '"GO Fest 2026"' }]);

  // A tag atom is offered the tags, each written up to its punctuation, as after a `#`.
  expect(offeredAt('tag(|', owned).map((row) => row.label)).toEqual(['Keepers', 'PvP:Great', 'Trade']);
  expect(take('tag(pv|)', 'PvP', owned)).toBe('tag(PvP)|');

  // All of them before anything is typed; then those starting with what was, ahead of those that hold it.
  expect(offeredAt('costume(|', owned).map((row) => row.label)).toEqual(['Holiday 2022', 'GO Fest 2026 Cap Red']);
  expect(offeredAt('costume(2026|', owned).map((row) => row.label)).toEqual(['GO Fest 2026 Cap Red']);
  expect(offeredAt('nickname(pv|', owned).map((row) => row.label)).toEqual(['pvp: ultra', 'Great PvP']);

  // One named by what is worn in place of a code is offered for that code in whole words too, which finds it.
  const scarf = { costume: ['Holiday 2022', 'Day Scarf'] };

  expect(offeredAt('costume(go fest 2024|', scarf).map((row) => row.label)).toEqual(['Day Scarf']);

  const wearing = (name: string, species: string | null, costumeEvolves: boolean | null = null) => ({
    species,
    dex: null,
    costume: [name],
    costumeEvolves,
    form: null,
    nickname: null,
    tags: [],
    country: null,
    events: [],
    ball: null,
    backgroundName: null,
  });

  // A name that is another costume on each species is offered as the title it has on those in the export.
  const shared = ownedBy(
    ['Gengar', 'Lapras', 'Snorlax', null].map((species) => wearing('Costume 2020', species)) as unknown as Parameters<
      typeof ownedBy
    >[0],
  );

  expect(shared.costume).toEqual(['Costume 2020', 'Halloween 2020', 'Scarf']);

  // So are Pikachu's two of one name. Snorlax's is not offered in quotes, as it would find those two as well.
  const gofest = ownedBy([
    wearing('Gofest 2022', 'Pikachu'),
    wearing('Gofest 2022', 'Pikachu', false),
    wearing('Gofest 2022', 'Snorlax', false),
  ] as unknown as Parameters<typeof ownedBy>[0]);

  expect(gofest.costume).toEqual(['GO Fest 2022', 'GO Fest 2022 Flowers', 'GO Fest 2022 Scarf']);
  expect(everyAt('costume(go fest 2022|', gofest).map((row) => row.label)).toEqual(gofest.costume);
  expect(offeredAt('costume(go fest 2022 s|', gofest).map((row) => row.label)).toEqual(['GO Fest 2022 Scarf']);
  expect(offeredAt('flowers|', gofest)).toMatchObject([{ writes: 'costume(GO Fest 2022 Flowers)' }]);

  // Written as an atom can hold it: in the export's own case, with the punctuation an atom refuses turned to a space.
  expect(take('nickname(ul|)', 'pvp ultra', owned)).toBe('nickname(pvp ultra)|');
  expect(read('nickname(pvp ultra)').error).toBeNull();

  // Nothing for an atom that takes no name, nor for a name the export does not hold.
  expect(offeredAt('iv(4|', owned)).toEqual([]);
  expect(offeredAt('costume(|')).toEqual([]);
});

test('with no export open, the atoms are offered every costume, form, ball and background the game has', () => {
  const owned = possible(DATA);
  const labels = (text: string) => offeredAt(text, owned).map((row) => row.label);

  // The costume forms and the costumes only the artwork knows, once each, in alphabetical order.
  expect(owned.costume).toContain('GO Fest 2026 Cap Red');
  expect(owned.costume).toContain('Holiday 2016');
  expect(new Set(owned.costume).size).toBe(owned.costume?.length);
  expect(owned.costume).toEqual(
    owned.costume?.toSorted((one, other) => one.localeCompare(other, undefined, { numeric: true })),
  );

  // The forms that are not costumes, and every ball in the game's own order, the two Safari Balls as one.
  expect(owned.form).toContain('Alolan');
  expect(owned.form).toContain('R');
  expect(owned.form).not.toContain('GO Fest 2026 Cap Red');
  expect(owned.ball).toEqual([
    'Poké Ball',
    'Great Ball',
    'Ultra Ball',
    'Master Ball',
    'Premier Ball',
    'Beast Ball',
    'GO Safari Ball',
  ]);

  // All of them before anything is typed; typing narrows them.
  expect(labels('costume(|')).toEqual(owned.costume);
  expect(labels('costume(cap r|')).toEqual(['GO Fest 2026 Cap Red']);
  expect(labels('costume(gofest 2026 cap r|')).toEqual(['GO Fest 2026 Cap Red']);
  expect(labels('ball(|')).toEqual(owned.ball);

  // Every background the game master names, whatever the rest of the query asks, a guise having none.
  expect(owned.background).toContain('Barcelona City Safari 2023');
  expect(owned.background).toHaveLength(Object.keys(DATA.backgroundNames).length);
  expect(possible(DATA, read('pikachu').tree).background).toEqual(owned.background);
  expect(labels('background(barcelona|)')).toEqual(['Barcelona City Safari 2023']);

  // Only an export names nicknames, tags, countries and events, and the costumes and forms wait for the game master.
  expect(labels('nickname(|')).toEqual([]);
  expect(labels('tag(|')).toEqual([]);
  expect(labels('country(|')).toEqual([]);
  expect(labels('event(|')).toEqual([]);
  expect(possible(null)).toEqual({ costume: [], form: [], shown: new Map(), ball: owned.ball, background: [] });
});

test('an atom is offered every costume, form, tag, event or ball, the list scrolling past what fits', () => {
  const forms = Array.from({ length: 80 }, (_, at) => `Form ${at}`);
  const nicknames = Array.from({ length: 80 }, (_, at) => `Nickname ${at}`);
  const owned: Owned = { form: forms, nickname: nicknames };

  expect(offeredAt('form(|', owned).map((row) => row.label)).toEqual(forms);

  // A nickname the reader gave, and a species from the dex, are narrowed by typing on rather than read through.
  expect(offeredAt('nickname(|', owned).map((row) => row.label)).toEqual(nicknames.slice(0, 50));
  expect(offeredAt('species(ch|')).toHaveLength(50);
  expect(offeredAt('family(ch|')).toHaveLength(50);
});

test('a species atom is offered the dex before a letter is typed, and from the first letter', () => {
  const labels = (text: string) => offeredAt(text).map((row) => row.label);

  // In the dex's own order, so a family reads together.
  expect(labels('species(|')).toEqual(SPECIES_NAMES.slice(0, 50));
  expect(labels('species(|').slice(0, 4)).toEqual(['Bulbasaur', 'Ivysaur', 'Venusaur', 'Charmander']);
  expect(labels('family(|')).toEqual(SPECIES_NAMES.slice(0, 50));

  // One letter is enough, those starting with it ahead of those holding it.
  expect(labels('species(p|').slice(0, 3)).toEqual(['Pidgey', 'Pidgeotto', 'Pidgeot']);
  expect(labels('species(p|')).toContain('Ponyta');
  expect(labels('family(z|')[0]).toBe('Zubat');
});

/** What the rest of the query asks beside the atom at the caret, `|` in `text`, as the box would type it. */
function restAt(text: string) {
  const bare = text.replace('|', '');
  const word = wordAt(bare, text.indexOf('|'));
  const rest = word === null ? null : restOf(bare, word);

  return rest === null ? null : arranged(rest);
}

test('an atom is narrowed by every part joined to it by `&`, and by nothing joined to it by a comma', () => {
  expect(restAt('species(unown) & form(|')).toBe('species(unown)');
  expect(restAt('form(|) & species(unown)')).toBe('species(unown)');
  expect(restAt('shiny & form(a|) & !species(unown)')).toBe('shiny & !species(unown)');
  expect(restAt('species(unown), form(|')).toBeNull();

  // A comma binds tighter than `&`, so the comma's parts narrow it together, and the atom's own brackets do too.
  expect(restAt('shiny, lucky & form(|')).toBe('shiny,lucky');
  expect(restAt('shiny & (species(unown), form(|))')).toBe('shiny');
  expect(restAt('shiny, (species(unown) & form(|))')).toBe('species(unown)');

  // Ruling the value out still looks for it among the same Pokémon, and a part ruled out is kept as it is.
  expect(restAt('species(unown) & !form(|')).toBe('species(unown)');

  // Read the way the box reads a pause: a bracket still open is closed, and what was left half way is dropped.
  expect(restAt('lucky & (species(unown) & form(|')).toBe('lucky & species(unown)');
  expect(restAt('species(unown) & form(|) &')).toBe('species(unown)');
  expect(restAt('cp & form(|')).toBeNull();

  // Nothing beside the atom, a word that is no atom, and a rest that does not read narrow nothing.
  expect(restAt('form(|')).toBeNull();
  expect(restAt('shiny & sh|')).toBeNull();
  expect(restAt('shiny & ) & form(|')).toBeNull();
});

/** The names an atom is offered at the caret, `|` in `text`, from the fixture's Pokémon that the rest of it finds. */
function keptAt(text: string) {
  const bare = text.replace('|', '');
  const word = wordAt(bare, text.indexOf('|'));
  const rest = word === null ? null : restOf(bare, word);
  const owned = rest === null ? ownedBy(ROWS) : keptBy(ROWS.filter((row) => JUDGE(rest, row) !== 'no'));

  return offers(word, owned, true)
    .filter((row) => !isExact(row))
    .map((row) => row.label);
}

test('an atom is offered the names on the Pokémon the rest of the query finds', () => {
  expect(keptAt('form(|')).toEqual(['Alolan', 'Antique', 'Attack', 'Blue', 'R']);
  expect(keptAt('species(unown) & form(|')).toEqual(['R']);
  expect(keptAt('!species(unown) & form(|')).toEqual(['Alolan', 'Antique', 'Attack', 'Blue']);
  expect(keptAt('species(pikachu) & costume(|')).toEqual(['GO Fest 2026 Cap Red']);

  // The species are the dex's while nothing narrows them, and then the Pokémon's, even before a letter is typed.
  expect(keptAt('species(|')).toEqual(SPECIES_NAMES.slice(0, 50));
  expect(keptAt('species(ma|')).toContain('Mankey');
  expect(keptAt('shiny & species(|')).toEqual(['Marowak']);
  expect(keptAt('form(r) & species(|')).toEqual(['Unown']);

  // A family reaches past the Pokémon found, and the rest finding none of them leaves nothing to offer.
  expect(keptAt('shiny & family(char|')).toContain('Charmander');
  expect(keptAt('species(unown) & costume(|')).toEqual([]);
});

/** The names an atom is offered at the caret, `|` in `text`, with no export open: the game master's the rest allows. */
function possibleAt(text: string) {
  const bare = text.replace('|', '');
  const word = wordAt(bare, text.indexOf('|'));
  const rest = word === null ? null : restOf(bare, word);

  return offers(word, possible(DATA, rest), true)
    .filter((row) => !isExact(row))
    .map((row) => row.label);
}

test('with no export open, an atom is offered what the game master has of what the rest of the query allows', () => {
  const pikachus = possibleAt('species(pikachu) & costume(|');

  // A species' costumes and no other's, found by the atom, by its name, by its dex number or by its family.
  expect(pikachus).toContain('GO Fest 2026 Cap Red');
  expect(pikachus).toContain('Holiday 2016');
  expect(pikachus).toContain('Fall 2019');
  expect(pikachus).not.toContain('2020');
  expect(pikachus).toEqual([...pikachus].sort((one, other) => one.localeCompare(other)));
  expect(possibleAt('pikachu & costume(|')).toEqual(pikachus);
  expect(possibleAt('25 & costume(|')).toEqual(pikachus);
  expect(possibleAt('species(unown) & costume(|')).toEqual([]);

  // A form, and a costume on the form a Pokémon wearing it is read as having.
  expect(possibleAt('species(unown) & form(|')).toEqual([
    ...'ABCDE',
    'Exclamation Point',
    ...'FGHIJKLMNOPQ',
    'Question Mark',
    ...'RSTUVWXYZ',
  ]);
  expect(possibleAt('species(sinistea) & costume(|')).toEqual(['Halloween 2026']);

  // A costume by the title it has on the species, and the species by that and by the name several share.
  expect(possibleAt('species(sableye) & costume(|')).toEqual(['Litwick Hat']);
  expect(possibleAt('costume(litwick hat) & species(|')).toEqual(['Sableye']);
  expect(possibleAt('costume(costume 2020) & species(|')).toEqual(['Pikachu', 'Gengar', 'Lapras', 'Sableye']);

  // Pikachu's two costumes called `Gofest 2022`, of which the game master has one as a form and its artwork the other.
  expect(possibleAt('species(pikachu) & costume(go fest 2022|')).toEqual([
    'GO Fest 2022 Flowers',
    'GO Fest 2022 Scarf',
  ]);
  expect(possibleAt('species(snorlax) & costume(go fest 2022|')).toEqual(['GO Fest 2022']);
  expect(possibleAt('costume(go fest 2022 flowers) & species(|')).toEqual(['Pikachu']);
  expect(possibleAt('costume(go fest 2022) & species(|')).toEqual(['Pikachu', 'Snorlax']);

  // A form by its title, and Spinda's patterns by their numbers.
  expect(possibleAt('species(zacian) & form(|')).toEqual(['Crowned Sword', 'Hero of Many Battles']);
  expect(possibleAt('species(spinda) & form(|').slice(0, 3)).toEqual(['Pattern 1', 'Pattern 2', 'Pattern 3']);
  expect(possibleAt('form(two-segment) & species(|')).toEqual(['Dudunsparce']);
  expect(possibleAt('form("hero") & species(|')).toEqual(['Zacian', 'Zamazenta', 'Palafin']);
  expect(possibleAt('form(plant cloak) & species(|')).toEqual(['Burmy', 'Wormadam']);

  expect(possibleAt('costume(halloween 2026) & species(sinistea) & form(|')).toEqual(['Antique', 'Phony']);
  expect(possibleAt('costume(halloween 2026 01) & species(sinistea) & form(|')).toEqual(['Antique', 'Phony']);
  expect(possibleAt('costume(spring 2026) & species(corsola) & form(|')).toEqual(['Galarian']);

  // Where the rest rules some out, the species are those it allows, in dex order, a family reaching all of its own.
  expect(possibleAt('form(alola) & species(|')).toEqual(expect.arrayContaining(['Rattata', 'Raichu', 'Marowak']));
  expect(possibleAt('form(alola) & species(|')).not.toContain('Pikachu');
  expect(possibleAt('form(alolan) & species(|')).toEqual(possibleAt('form(alola) & species(|'));
  expect(possibleAt('form("paldean") & species(|')).toEqual(possibleAt('form("paldea") & species(|'));
  expect(possibleAt('costume(holiday 2016) & species(|')).toEqual(['Pikachu', 'Raichu', 'Pichu']);
  expect(possibleAt('+pichu & species(|')).toEqual(['Pikachu', 'Raichu', 'Pichu']);
  expect(possibleAt('family(raichu) & species(|')).toEqual(['Pikachu', 'Raichu', 'Pichu']);

  // A name reaches a species by a later word as well, as the judge reads it.
  expect(possibleAt('koko & species(|')).toEqual(['Tapu Koko']);
  expect(possibleAt('mime & species(|')).toEqual(['Mr. Mime', 'Mime Jr.']);
  expect(possibleAt('+mime & form(|')).toEqual(possibleAt('+mime jr. & form(|'));

  // A costume is asked for by its title or by the game master's name for it, the whole of either in quotes.
  expect(possibleAt('costume(go fest 2026 cap) & species(|')).toEqual(['Pikachu']);
  expect(possibleAt('costume(gofest 2026 cap) & species(|')).toEqual(['Pikachu']);
  expect(possibleAt('costume("gofest 2026 cap red") & species(|')).toEqual(['Pikachu']);
  expect(possibleAt('species(mewtwo) & costume(|')).toEqual(['Armored', 'One Year Anniversary']);
  expect(possibleAt('costume(armored) & species(|')).toEqual(['Mewtwo']);

  // A family a regional form splits reaches only the forms in the line named, where the game's `+` reaches them all.
  expect(possibleAt('+mr. rime & species(|')).toEqual(['Mr. Mime', 'Mime Jr.', 'Mr. Rime']);
  expect(possibleAt('family(mr. rime) & species(|')).toEqual(['Mr. Mime', 'Mr. Rime']);
  expect(possibleAt('family(mime jr.) & form(|')).toEqual([]);

  // Ruled out, a species takes away the costumes only it wears.
  expect(possibleAt('!species(pikachu) & costume(|')).toContain('Fall 2019');
  expect(possibleAt('!species(pikachu) & costume(|')).not.toContain('GO Fest 2026 Cap Red');

  // A costume drawn on one form of a species is that form's alone.
  const icon = 'pm77.fGALARIAN.cGOFEST_2021_NOEVOLVE.icon.png';
  const worn = { dex: 77, name: 'Gofest 2021', form: 'Galarian', icon, shiny: null, evolves: false };
  const dressed = (form: string) => possible({ ...DATA, costumeIcons: [worn] }, read(`ponyta & ${form}`).tree).costume;

  expect(dressed('form(galarian)')).toEqual(['GO Fest 2021']);
  expect(dressed('!form(galarian)')).toEqual([]);

  // What the game master cannot answer narrows nothing: a term, a name no species starts, a mark, and a comma.
  const every = possible(DATA).costume;

  expect(possibleAt('shiny & costume(|')).toEqual(every);
  expect(possibleAt('pvp & costume(|')).toEqual(every);
  expect(possibleAt('@fire & costume(|')).toEqual(every);
  expect(possibleAt('species(pikachu), costume(|')).toEqual(every);

  // The species are the dex's while nothing rules one out.
  expect(possibleAt('shiny & species(|')).toEqual(SPECIES_NAMES.slice(0, 50));
  expect(possibleAt('!costume(holiday) & species(|')).toEqual(SPECIES_NAMES.slice(0, 50));
  expect(possibleAt('shiny & species(pika|')).toContain('Pikachu');
});

test('between the brackets of an atom, what goes there is said, and nowhere else', () => {
  expect(hint('iv(', wordAt('iv(', 3))).toBe(ATOMS.get('iv')?.help);
  expect(hint('shiny & caught(20', wordAt('shiny & caught(20', 17))).toBe(ATOMS.get('caught')?.help);
  expect(hint('shiny', wordAt('shiny', 5))).toBeUndefined();
  expect(hint('', null)).toBeUndefined();
});

/** What is said with the caret at `|` in `text`. */
const hintAt = (text: string) => hint(text.replace('|', ''), wordAt(text.replace('|', ''), text.indexOf('|')));

test('a range or a move slot taken from the list says what goes with it, and has it given before it is read', () => {
  const cp = completions('cp').find((row) => row.label === 'CP');
  const slot = completions('fast').find((row) => row.writes === '@1');

  expect(hintAt(take('shiny & |', 'cp'))).toBe(cp?.help);
  expect(hintAt(take('|', 'attack'))).toMatch(/^Add a number or a span\. .*`3` is 11–14/);
  expect(hintAt(take('|', '@1'))).toBe(slot?.help);
  expect(awaiting('shiny & cp', 'shiny & cp'.length)).toBe(true);
  expect(awaiting('attack', 0)).toBe(true);
  expect(awaiting('@4', 2)).toBe(true);

  // Given one, or a phrase that is a search on its own, there is nothing more to say or wait for.
  expect(hintAt('cp1500|')).toBeUndefined();
  expect(hintAt('4|attack')).toBeUndefined();
  expect(hintAt('@1fire|')).toBeUndefined();
  expect(hintAt('mega|')).toBeUndefined();
  expect(awaiting('cp1500', 6)).toBe(false);
  expect(awaiting('mega', 4)).toBe(false);
});

test('HP and HP IV Bars both say which side of `hp` a number goes on for each', () => {
  const said = /^A number after `hp` is the Pokémon's HP, as in `hp100-`\. One in front is its HP IV\. .*`4` is 15\.$/;

  // HP leaves the caret after what it writes, and the IV in front of it.
  expect(hintAt('hp|')).toMatch(said);
  expect(hintAt('|hp')).toMatch(said);
});

test('a word for time offers Age and Catch Date, and Age says that it counts days', () => {
  for (const word of ['today', 'yesterday', 'day', 'days', 'week', 'month']) {
    expect(writes(word), word).toEqual(['age', 'caught()']);
  }

  const age = completions('age').find((row) => row.label === 'Age');

  // On its row, and again beside what to type once it is taken.
  expect(age).toMatchObject({ help: expect.stringMatching(/days/), helpOn: 'row' });
  expect(hintAt(take('|', 'age'))).toBe(`Add a number or a span. ${age?.help}`);
});

test('Quantity says that it counts the whole species, on its row and again beside what to type', () => {
  const row = completions('quantity').find(({ label }) => label === 'Quantity') as Completion;

  expect(row).toMatchObject({ writes: 'count', help: expect.stringMatching(/shiny or not/), helpOn: 'row' });
  expect(numberAfter(row)).toBe(`Add a number or a span. ${row.help}`);

  // `mega` reads as a search without its number too, and a term takes none.
  expect(numberAfter({ writes: 'mega', label: 'Mega Level', kind: '' })).toBe('Add a number or a span.');
  expect(numberAfter({ writes: 'dynamax', label: 'Can Dynamax', kind: '' })).toBeUndefined();
});

test('every range phrase and move slot left without its value is dropped, the phrases that search on their own kept', () => {
  // Some ranges are filed under another kind, as the Max ones are under Max, so every row is looked at.
  const dropped = catalogue().filter((row) => row.writes !== '' && finished(row.writes) === '');

  // Every one of them alone reads as a nickname, which nobody taking the row meant. HP and the HP IV both write `hp`.
  expect([...new Set(dropped.map((row) => row.writes))].sort()).toEqual(
    ['@1', '@2', '@3', '@4', 'age', 'attack', 'candykm', 'countcandy', 'countcandyxl', 'cp', 'defense']
      .concat(['distance', 'hp', 'maxguard', 'maxmove', 'maxspirit', 'year'])
      .sort(),
  );
  expect(finished('mega')).toBe('mega');
  expect(finished('count')).toBe('count');
  expect(finished('buddy')).toBe('buddy');
  expect(finished('dynamax')).toBe('dynamax');
});

test('a word not yet started is offered the kinds only where the reader asked for them', () => {
  expect(offers(wordAt('shiny & ', 8), NOTHING, false)).toEqual([]);
  expect(offers(wordAt('shiny & ', 8), NOTHING, true)).toEqual(browse(''));
  expect(offers(null, NOTHING, true)).toEqual([]);
});

test('a caret between the brackets of an empty atom is awaiting its value, and nowhere else is', () => {
  expect(awaiting('shiny & costume()', 'shiny & costume('.length)).toBe(true);
  expect(awaiting('costume(  )', 'costume( '.length)).toBe(true);
  expect(awaiting('costume(  )', 'costume(  '.length)).toBe(true);
  expect(awaiting('costume(', 'costume('.length)).toBe(true);
  expect(awaiting('!iv()', '!iv('.length)).toBe(true);

  // Past the `)` of an atom typed whole, which is read on the pause, and on its name, up to the `(` itself.
  expect(awaiting('shiny & iv()', 'shiny & iv()'.length)).toBe(false);
  expect(awaiting('iv()', 'i'.length)).toBe(false);
  expect(awaiting('iv()', 'iv'.length)).toBe(false);

  // An atom never closed with the query going on after it, the caret still in front of the punctuation.
  expect(awaiting('costume( & shiny', 'costume('.length)).toBe(true);
  expect(awaiting('costume( & shiny', 'costume( & shiny'.length)).toBe(false);

  // A value typed, the caret gone on to another word, or no atom at all.
  expect(awaiting('costume(g)', 'costume(g'.length)).toBe(false);
  expect(awaiting('costume() & shiny', 'costume() & shiny'.length)).toBe(false);
  expect(awaiting('shiny', 3)).toBe(false);
});

test('a joiner left at the end says nothing yet, and is dropped', () => {
  expect(finished('shiny & ')).toBe('shiny');
  expect(finished('fire,')).toBe('fire');
  expect(finished('shiny|lucky;')).toBe('shiny|lucky');
  expect(finished('!')).toBe('!');
  expect(finished('')).toBe('');
});

test('a range phrase or a move slot with nothing after it is dropped, with its `!` and the joiner tying it on', () => {
  expect(finished('shiny & cp')).toBe('shiny');
  expect(finished('shiny & cp & ')).toBe('shiny');
  expect(finished('cp & shiny')).toBe('shiny');
  expect(finished('shiny, !@1 & lucky')).toBe('shiny & lucky');
  expect(finished('shiny & cp, lucky')).toBe('shiny & lucky');
  expect(finished('shiny & !@1, lucky, cp')).toBe('shiny & lucky');
  expect(finished('(cp) & shiny')).toBe('shiny');
  expect(finished('!(cp), lucky')).toBe('lucky');
  expect(finished('shiny & !( (cp) )')).toBe('shiny');
  expect(finished('shiny & (cp, lucky)')).toBe('shiny & (lucky)');
  expect(finished('fire & attack, hp')).toBe('fire');
  expect(finished('CP')).toBe('');

  // Given its number or its move, it stays.
  expect(finished('shiny & cp1500-')).toBe('shiny & cp1500-');
  expect(finished('4attack & @1fire')).toBe('4attack & @1fire');
});

test('a phrase dropped takes every `!` in front of it, spaced or doubled, and leaves those of a finished term', () => {
  expect(finished('shiny & ! cp & lucky')).toBe('shiny & lucky');
  expect(finished('!!cp & lucky')).toBe('lucky');
  expect(finished('! (cp) & lucky')).toBe('lucky');
  expect(finished('shiny & ! cp')).toBe('shiny');
  expect(finished('! ! cp, lucky')).toBe('lucky');
  expect(finished('shiny & !! ( ! (! !@1) ) & lucky')).toBe('shiny & lucky');
  expect(finished('! (shiny & ! cp) & lucky')).toBe('! (shiny) & lucky');

  expect(finished('! cp & ! lucky')).toBe('! lucky');
  expect(finished('! lucky & ! cp')).toBe('! lucky');
  expect(finished('shiny & !! ( ! cp1500-) & ! mega')).toBe('shiny & !! ( ! cp1500-) & ! mega');
});

test('what is left out of a search for want of a number or a move is said, and what goes after it', () => {
  const said = (text: string) => readBox(text).leftOut.map(whyLeftOut);

  expect(said('!shiny & !candykm')).toEqual(['`candykm` needs a number, as in `candykm20`, so it was left out.']);
  expect(said('Candykm | sort by cp')).toEqual(['`candykm` needs a number, as in `candykm20`, so it was left out.']);
  expect(said('attack, hp & !(@1) & year & hp')).toEqual([
    '`attack` needs a number, as in `4attack`, so it was left out.',
    '`@1` needs a move after it, so it was left out.',
    '`year` needs a number, as in `year2016`, so it was left out.',
    '`hp` needs a number, as in `hp100`, so it was left out.',
  ]);
  expect(said('shiny & defence')).toEqual(['`defence` needs a number, as in `4defense`, so it was left out.']);

  // Every example reads as the pill it is of. A joiner alone was no term, and a phrase that is one stays.
  for (const range of RANGES) {
    for (const [, example = ''] of said(spanned(range, ''))
      .join()
      .matchAll(/as in `(.*?)`/g)) {
      expect(read(example).tree, example).toMatchObject({ parts: [{ kind: 'range' }] });
    }
  }

  expect([...said('shiny & '), ...said('shiny & mega'), ...said('cp1500'), ...said('')]).toEqual([]);
});

test('a number past what a term goes to is said to be read as another, with what to type for it', () => {
  expect(whyChanged('shiny & !14attack')).toEqual([
    'IVs count in bars from 0 to 4, so `14attack` was read as `4attack`. For the Attack IV itself, type ' +
      '`attack(14)`, which works on this page only.',
  ]);
  expect(whyChanged('year2026-12 | sort by cp')).toEqual([
    'The numbers for Year Caught run from 2016 to 2099 here, so `year2026-12` was read as `year2016-2026`. For one ' +
      'month, type `caught(2026-12)`, which works on this page only.',
  ]);
  expect(whyChanged('buddy9, buddy9')).toEqual([
    'The numbers for Buddy Level run from 0 to 5 here, so `buddy9` was read as `buddy5`.',
  ]);

  // What to type is what asks for the number, and Copy has a term for the bar a 15 fills.
  for (const [typed, instead] of [
    ['3-12defence', 'For the Defence IV itself, type `defense(3-12)`, which works on this page only.'],
    ['15hp', 'For the HP IV itself, type `stamina(15)`.'],
    ['100-hp', 'For its HP, type `hp100-`.'],
    ['600hp', '`600hp` was read as `4hp`.'],
    ['100-600hp', '`100-600hp` was read as `4hp`.'],
    ['year2026-3', 'For one month, type `caught(2026-03)`, which works on this page only.'],
    ['year2010-2030', '`year2010-2030` was read as `year2016-2030`.'],
    ['20attack', '`20attack` was read as `4attack`.'],
    ['0', '`0` was read as `1`.'],
  ] as const) {
    expect(whyChanged(typed)[0]?.endsWith(instead), typed).toBe(true);
  }

  // Nothing is said of a number the term goes to, nor of a nought that opens the top.
  for (const typed of ['4attack', 'cp3000-0', 'year2020-0', '2000-cp', 'mega', 'attack(14)', '#14attack', 'cp', '']) {
    expect(whyChanged(typed), typed).toEqual([]);
  }
});

test('a species typed without its signs, accents or spaces is written as the game spells it', () => {
  const written = (text: string, rows: readonly Row[] = []) => arranged(speltOut(treeOf(text), rows));

  expect(written('mrmime, mr mime, hooh, farfetchd, farfetch’d, flabebe, porygonz')).toBe(
    "mr. mime,mr. mime,ho-oh,farfetch'd,farfetch'd,flabébé,porygon-z",
  );
  expect(written('legendary & !hooh & (+mimejr, family(mrmime))')).toBe(
    'legendary & !ho-oh & +mime jr.,family(mr. mime)',
  );

  // Every species the box offers, from its name folded, but for the two that fold alike.
  const folded = SPECIES_NAMES.filter((name) => written(fold(name)) !== name.toLowerCase());

  expect(folded).toEqual(['Nidoran♀', 'Nidoran♂']);

  // Nothing else is touched: a name spelt right, half a name, another mark's, a term and an exact atom.
  for (const text of ['Mr. Mime', 'PIKACHU', 'mrmi', 'nidoran', '#hooh', '@mew', 'shiny', 'family("mrmime")']) {
    expect(written(text)).toBe(arranged(treeOf(text)));
  }

  // Nor a word that a nickname starts with or a tag is, which the game finds by it.
  const row = (own: Partial<Row>) => [{ ...ROWS[0], nickname: null, tags: [], ...own } as Row];

  expect(written('hooh', row({ nickname: 'HoOh 100' }))).toBe('hooh');
  expect(written('hooh, +hooh', row({ tags: ['Hooh'] }))).toBe('hooh,+ho-oh');
  expect(written('hooh', row({ nickname: 'Ho-Oh', tags: ['Hoohs'] }))).toBe('ho-oh');
});

test('a term or a buddy level typed by its name in the list is read as its row', () => {
  // Each named in plain words, not `@ Fire` or `4 ★`, with what its row writes.
  const named = [
    ...CATEGORIES.flatMap(({ terms }) => terms.map(({ label, term }) => [label, term] as const)),
    ...RANGES.flatMap(({ prefix, levels = [] }) => levels.map((level, at) => [level, `${prefix}${at}`] as const)),
  ].filter(([label]) => /^[\p{Letter}\p{Number} ]+$/u.test(label));

  expect(named).toHaveLength(95);

  const readAs = (text: string, rows: readonly Row[] = []) => {
    const { tree, leftOut } = readBox(text);

    expect(leftOut, text).toEqual([]);

    return tree === null ? null : speltOut(tree, rows);
  };

  for (const [label, term] of named) {
    for (const typed of [label, label.toLowerCase(), fold(label)]) {
      expect(readAs(typed), typed).toEqual(treeOf(term));
      expect(readAs(`shiny, (lucky & !${typed})`), typed).toEqual(treeOf(`shiny, (lucky & !${term})`));
    }

    // No species would be found by one read as a name, so none is out of reach.
    if (!IDS_BY_TERM.has(label.toLowerCase())) {
      expect(
        SPECIES_NAMES.filter((name) => startsWord(name, label)),
        label,
      ).toEqual([]);
    }
  }

  // The reader's own word as part of a longer one, beside a sign or between an atom's brackets.
  for (const own of [
    'baby pika',
    'gen 10',
    'bab',
    'baby.',
    '#tagged',
    '+baby',
    '@event',
    'tag(baby)',
    '!event(event)',
  ]) {
    expect(readAs(own), own).toEqual(treeOf(own));
  }

  // And as a tag in the export, or the start of a nickname, which the game finds by it.
  const row = (own: Partial<Row>) => [{ ...ROWS[0], nickname: null, tags: [], ...own } as Row];

  expect(readAs('!baby', row({ tags: ['Baby'] }))).toEqual(treeOf('!baby'));
  expect(readAs('gen 1, buddy', row({ nickname: 'Buddy 3' }))).toEqual(treeOf('1-151, buddy'));
  expect(readAs('baby', row({ nickname: 'Crybaby', tags: ['Babies'] }))).toEqual(treeOf('eggsonly'));
});

test('a filter typed by its name in the list is read as its row', () => {
  const named = [
    'All Pokémon',
    'My keepers',
    "I'm keeping",
    '4* only',
    'Mew 🔥',
    'Mew',
    'Mr. Mime',
    'Shiny',
    'Baby',
    'x',
  ];

  const readAs = (text: string, rows: readonly Row[] = []) => {
    const { tree, error } = readBox(text);

    expect(error, text).toBeNull();

    return tree === null ? null : speltOut(tree, rows, named);
  };

  for (const name of named.slice(0, 5)) {
    for (const typed of [name, name.toLowerCase(), name.replaceAll(/[ é']/g, (at) => (at === 'é' ? 'e' : ''))]) {
      const offered = offers(wordAt(typed, typed.length), { filter: named }, true);
      const chosen = offered.find(({ kind, label }) => kind === 'Filter' && label === name)?.writes ?? '';

      expect(readAs(typed), typed).toEqual(treeOf(chosen));
      expect(readAs(`shiny, (lucky & !${typed})`), typed).toEqual(treeOf(`shiny, (lucky & !${chosen})`));
    }
  }

  // Not where a species, a term or a level goes by the name, nor for a word the list offers no filters for, part of a
  // name, another mark's word or an atom's value.
  for (const [typed, found] of [
    ['mew', 'mew'],
    ['mr mime', 'mr. mime'],
    ['shiny', 'shiny'],
    ['baby', 'eggsonly'],
    ['x', 'x'],
    ['keepers', 'keepers'],
    ['#my keepers', '#my keepers'],
    ['tag(my keepers)', 'tag(my keepers)'],
  ] as const) {
    expect(readAs(typed), typed).toEqual(treeOf(found));
  }

  // One of the reader's own tags or nicknames stays a name.
  const row = (own: Partial<Row>) => [{ ...ROWS[0], nickname: null, tags: [], ...own } as Row];

  expect(readAs('!my keepers', row({ tags: ['My Keepers'] }))).toEqual(treeOf('!my keepers'));
  expect(readAs('my keepers', row({ nickname: 'My keepers 2' }))).toEqual(treeOf('my keepers'));

  // The view tail after it is read as it is after its row.
  expect(readBox('all pokemon | sort by cp', (tree) => speltOut(tree, [], named))).toEqual(
    readBox('filter(All Pokémon) | sort by cp'),
  );

  // And the box, opened again, starts another clause after it.
  expect(joinerFor('my keepers', 's', false, named)).toBe(' & ');
});

test('a range phrase or a move slot with a bracket after it is refused, not dropped to leave a dex number', () => {
  for (const text of ['cp(1500-2500)', 'shiny & !cp(1500-2500)', 'cp (1500)', 'attack (15)', '@1(fire)']) {
    expect(finished(text), text).toBe(text);
    expect(readBox(text), text).toMatchObject({ tree: null, error: expect.any(String) });
  }

  // One inside the brackets is still half way.
  expect(finished('shiny & (cp)')).toBe('shiny');
});

test('the box reads the site’s own words as the game’s, where a search from anywhere else does not', () => {
  const pairs = {
    'genderless': 'genderunknown',
    '!Genderless, shiny': '!genderunknown, shiny',
    '4attack & 4defence & 4hp': '4attack & 4defense & 4hp',
    '!0-2defence': '!0-2defense',
    'defence(15)': 'defense(15)',
  };

  for (const [mine, game] of Object.entries(pairs)) {
    expect(readBox(mine), mine).toEqual(readBox(game));
    expect(read(mine), mine).not.toEqual(read(game));
  }

  // Still wanting a number, so it is left out as `defense` is.
  expect(readBox('shiny & defence').tree).toEqual(readBox('shiny').tree);

  expect(tints('genderless, 4defence').map(({ kind }) => kind)).toEqual(['term', 'range']);
  expect(completions('genderless').map(({ label }) => label)).toEqual(['Unknown']);

  // What the rest asks of the Pokémon an atom's value is found on is read so too, and so is where that value starts.
  const text = '!genderless & defence(15';
  const word = wordAt(text, text.length);

  expect(word).toMatchObject({ typed: '15', atom: 'defense' });
  expect(word === null ? null : restOf(text, word)).toEqual({ kind: 'term', id: 'genderunknown', negated: true });

  // A word that is part of a longer name, or another mark's, stays the reader's own.
  for (const own of ['shiny genderless', 'genderlessness', '#genderless', '+defence', 'species(defence)']) {
    expect(readBox(own).tree, own).toEqual(read(own).tree);
  }

  expect(readBox('shiny defence(15)').error).toBe('An `&` or a `,` is missing in front of `defence`');
  expect(read('shiny defence(15)').error).toBe('There is no function called `defence`');
});

test('a joiner just typed starts a clause, where the kinds are offered unasked', () => {
  const at = (text: string) => startsClause(text, text.length);

  expect([at('shiny&'), at('shiny & '), at('fire,'), at('fire, '), at('shiny|'), at('fire;')]).toEqual([
    true,
    true,
    true,
    true,
    true,
    true,
  ]);

  // A word begun, an empty box, a negation and an atom's brackets are not a new clause.
  expect([at('shiny&k'), at(''), at('  '), at('shiny&!'), at('shiny&costume(')]).toEqual([
    false,
    false,
    false,
    false,
    false,
  ]);

  // The caret, not the end of the text, is what counts.
  expect(startsClause('shiny&lucky', 6)).toBe(true);
  expect(startsClause('shiny&lucky', 5)).toBe(false);
  expect(startsClause('shiny&!(lucky)', 7)).toBe(false);

  // And the word there is offered the kinds, as an empty box is.
  expect(offers(wordAt('shiny&', 6), {}, startsClause('shiny&', 6))).toEqual(browse(''));
});

test('text is made ready for another clause with one `&`, and an empty box with none', () => {
  expect(joined('shiny')).toBe('shiny & ');
  expect(joined('shiny & ')).toBe('shiny & ');
  expect(joined('fire,')).toBe('fire & ');
  expect(joined('  ')).toBe('');
});

test('a word with a joiner writes it in front of the row taken, and leaves the caret after the row', () => {
  const text = 'shiny | group by family';
  const word = { start: 5, end: 5, typed: '', joiner: ' & ' };
  const after = taken(text, word, { writes: 'lucky', label: 'Lucky', kind: 'Status' });

  expect(after).toEqual({ text: 'shiny & lucky | group by family', start: 5, written: ' & lucky', caret: 13 });

  // An atom's row leaves the caret between its brackets, past the joiner.
  expect(taken('shiny', word, { writes: 'species()', caret: 8, label: 'Species', kind: 'Atoms' })).toEqual({
    text: 'shiny & species()',
    start: 5,
    written: ' & species()',
    caret: 16,
  });
});

test('a row taken in front of a `!`, a bracket or an atom does not run on to it', () => {
  for (const [text, chosen, after] of [
    // What a `!` rules out goes with it, as a word without one does.
    ['shiny & |!lucky', 'shadow', 'shiny & shadow|'],
    ['shiny & | ! lucky, fire', 'shadow', 'shiny & shadow|, fire'],

    // Brackets stay, the row joined to them by a comma in a list of either, or else by an `&`.
    ['shiny, |(lucky & shadow)', 'water', 'shiny, water|, (lucky & shadow)'],
    ['shiny & |(lucky, shadow)', 'water', 'shiny & water| & (lucky, shadow)'],
    ['shiny,| (lucky & shadow)', 'water', 'shiny,water|, (lucky & shadow)'],
    ['|!(lucky, shadow)', 'water', 'water| & !(lucky, shadow)'],
    ['shiny, wat|!lucky', 'water', 'shiny, water|, !lucky'],

    // So do an atom's, and the caret still goes between the brackets of one taken.
    ['|iv(40-)', 'costume()', 'costume(|) & iv(40-)'],
    ['shiny, |!iv(40-', 'water', 'shiny, water|, !iv(40-'],

    // A `!` in front of the caret stays on the brackets or the atom, but goes with a word the reader has begun.
    ['shiny, !|(lucky & shadow)', 'water', 'shiny, water|, !(lucky & shadow)'],
    ['shiny & ! !| (lucky, shadow)', 'water', 'shiny & water| & ! ! (lucky, shadow)'],
    ['!|iv(40-)', 'costume()', 'costume(|) & !iv(40-)'],
    ['shiny, !|lucky', 'water', 'shiny, !water|'],
    ['shiny, !wat|(lucky & shadow)', 'water', 'shiny, !water|, (lucky & shadow)'],

    // Nothing is written in front of anything else.
    ['(|, lucky)', 'water', '(water|, lucky)'],
    ['(shiny & |)', 'water', '(shiny & water|)'],
  ] as const) {
    expect(take(text, chosen)).toBe(after);
  }
});

test('a row taken behind a `)` does not run on to it', () => {
  for (const [text, chosen, after] of [
    // Joined by an `&`, but in a list of either by its comma.
    ['(lucky, shadow)| & fire', 'water', '(lucky, shadow) & water| & fire'],
    ['(lucky, shadow)|', 'water', '(lucky, shadow) & water|'],
    ['(lucky & shadow)|, fire', 'water', '(lucky & shadow), water|, fire'],
    ['(lucky, shadow)| | sort by cp', 'water', '(lucky, shadow) & water| | sort by cp'],
    ['((lucky, shadow)|) & fire', 'water', '((lucky, shadow) & water|) & fire'],

    // However many spaces are between the two, and with a word begun there, as behind an atom.
    ['(lucky & shadow) | , fire', 'water', '(lucky & shadow), water| , fire'],
    ['(lucky, shadow)wat| & fire', 'water', '(lucky, shadow) & water| & fire'],
    ['iv(40-) | & fire', 'costume()', 'iv(40-) & costume(|) & fire'],
    ['iv(40-)wat|', 'water', 'iv(40-) & water|'],
    ['iv(40-)| & fire', 'water', 'iv(40-) & water| & fire'],
    ['(costume(fall)|, shadow)', 'water', '(costume(fall), water|, shadow)'],

    // A `!` typed between the two still rules the row out.
    ['(lucky, shadow)!| & fire', 'water', '(lucky, shadow) & !water| & fire'],
    ['(lucky & shadow) !wat|, fire', 'water', '(lucky & shadow), !water|, fire'],

    // With a bracket or a `!` behind the row as well, it runs on to neither.
    ['(lucky, shadow)|(fire, grass)', 'water', '(lucky, shadow) & water| & (fire, grass)'],
    ['(lucky, shadow)|!fire', 'water', '(lucky, shadow) & water|'],
  ] as const) {
    expect(take(text, chosen)).toBe(after);
  }
});

test('a term typed or pasted after a finished search has an `&` put in front of it', () => {
  // After a term, a range with its number, an atom and a group.
  expect(joinerFor('shiny', 'p')).toBe(' & ');
  expect(joinerFor('4*', 'p')).toBe(' & ');
  expect(joinerFor('cp1500', 's')).toBe(' & ');
  expect(joinerFor('nickname(bob)', 'p')).toBe(' & ');
  expect(joinerFor('(shiny, lucky)', 'p')).toBe(' & ');
  expect(joinerFor('shiny', 'cp1000-1500&pikachu,raichu')).toBe(' & ');
  expect(joinerFor('shiny', '4')).toBe(' & ');

  // A name is finished only where it is a whole species or a row's whole name, or the letter may be the next of it.
  expect(joinerFor('shiny & pikachu', 's')).toBe(' & ');
  expect(joinerFor('shiny & tagged', 's')).toBe(' & ');
  expect(joinerFor('+pikachu', 's')).toBe(' & ');
  expect(joinerFor('Mr. Mime', 's')).toBe(' & ');
  expect(joinerFor('pika', 'c')).toBe('');
  expect(joinerFor('#pikachu', 's')).toBe('');
  expect(joinerFor('species(pi', 'k')).toBe('');
});

test('a row taken at the end of a search leaves an `&` waiting, and a term typed after it is one of its own', () => {
  const row = (term: string, label: string) => ({ writes: term, label, kind: '' });

  expect(waitingAfter('shiny', 5, row('shiny', 'Shiny'))).toEqual({
    joiner: ' & ',
    front: 'shiny',
    rest: '',
    taken: true,
  });

  const text = 'lucky & species(mew) | group by family';

  expect(waitingAfter(text, 20, row('mew)', 'Mew'))).toMatchObject({
    front: 'lucky & species(mew)',
    rest: ' | group by family',
  });

  // After a `|` that starts no tail, which joins as an `&` does.
  expect(waitingAfter('shiny | lucky', 13, row('lucky', 'Lucky'))).toMatchObject({ front: 'shiny | lucky' });

  // Not in the middle of a search or in its view tail.
  expect(waitingAfter('shiny & lucky', 5, row('shiny', 'Shiny'))).toBe(null);
  expect(waitingAfter(text, text.length, row('family', 'Family'))).toBe(null);

  // A range wants a number next, `mega` too, though it reads as a term without one. A tag and a level are whole.
  expect(waitingAfter('mega', 4, row('mega', 'Mega Level'))).toBe(null);
  expect(joinerFor('#keep', 's', true)).toBe(' & ');
  expect(joinerFor('buddy5', '4', true)).toBe(' & ');

  // What the reader types to go on with the term taken is left to them.
  for (const first of [',', '&', '-', ' ']) {
    expect(joinerFor('buddy2', first, true)).toBe('');
  }
});

test('a digit after a number or an open range goes on with it, where a letter starts a term', () => {
  expect(joinerFor('cp1500-', '2')).toBe('');
  expect(joinerFor('cp1500-', '2000')).toBe('');
  expect(joinerFor('cp150', '0')).toBe('');
  expect(joinerFor('cp1500', '-')).toBe('');
  expect(joinerFor('cp1500-', 's')).toBe(' & ');
});

test('punctuation typed after a finished search has nothing put in front of it, but for a `(` or a `!`', () => {
  const starting = ['(', '!'];

  for (const first of [...Object.keys(PUNCTUATION).filter((key) => !starting.includes(key)), '-']) {
    expect(joinerFor('shiny', first)).toBe('');
    expect(joinerFor('shiny', ` ${first}pikachu`)).toBe('');
  }

  // Either starts another term, typed or pasted.
  for (const first of starting) {
    expect(joinerFor('shiny', first)).toBe(' & ');
    expect(joinerFor('cp1500-', `${first}pikachu, eevee)`)).toBe(' & ');
    expect(joinerFor('(shiny, lucky)', ` ${first}pikachu`)).toBe(' &');
    expect(joinerFor('buddy2', first, true)).toBe(' & ');

    // Not after a word still being typed, or where one already starts.
    for (const front of ['cp', 'pika', 'shiny &', 'shiny & (', 'shiny & !', '']) {
      expect(joinerFor(front, first), front).toBe('');
    }
  }

  // Right after an atom's name a `(` opens its brackets, unless the name is a row taken, which is a whole term.
  expect(joinerFor('shiny & costume', '(')).toBe('');
  expect(joinerFor('shiny & costume', '!')).toBe(' & ');
  expect(joinerFor('shiny & costume ', '(')).toBe('& ');
  expect(joinerFor('costume', '(', true)).toBe(' & ');

  // Nor does anything after an `&` or a bracket already there, or in an empty box.
  expect(joinerFor('shiny &', 'p')).toBe('');
  expect(joinerFor('shiny & (', 'p')).toBe('');
  expect(joinerFor('', 'p')).toBe('');
});

test('an `&` put in goes by the spaces typed around it, and waits for what comes after them', () => {
  expect(joinerFor('shiny', ' pikachu')).toBe(' &');
  expect(joinerFor('shiny ', 'p')).toBe('& ');
  expect(joinerFor('shiny', ' ')).toBe('');

  const waiting = { joiner: ' & ', front: 'shiny', rest: ' | group by family' };

  expect(joinerAt(waiting, 'shiny | group by family', 5)).toBe(' & ');
  expect(joinerAt(waiting, 'shiny | group by family', 6)).toBe('& ');
  expect(joinerAt(waiting, 'shiny   | group by family', 7)).toBe('& ');

  // Nor anywhere else the caret has gone, or once none is waiting.
  expect(joinerAt(waiting, 'shiny | group by family', 4)).toBe('');
  expect(joinerAt(waiting, 'shiny | group by family', 7)).toBe('');
  expect(joinerAt(null, 'shiny | group by family', 5)).toBe('');
});

test('a word or an `&` typed past the view tail starts a clause, and a `,` or a `|` goes on with the tail', () => {
  const text = 'shiny | group by family';
  const waiting = { joiner: ' & ', front: 'shiny', rest: ' | group by family' };

  for (const added of ['p', '4', '!', '(', 'pikachu & lucky']) {
    expect(joinerPast(waiting, text, text.length, added), added).toBe(' & ');
    expect(joinerPast(waiting, `${text}  `, text.length + 1, added), added).toBe(' & ');
  }

  for (const added of [',', ', species', '|', ' | sort by cp', ')', ' ']) {
    expect(joinerPast(waiting, text, text.length, added), added).toBe(null);
  }

  // One space between the `&` and what is pasted with a space of its own.
  expect(joinerPast(waiting, text, text.length, ' pikachu')).toBe(' &');

  // An `&` typed or pasted is the one there is, with a space in front of it.
  expect(joinerPast(waiting, text, text.length, '&')).toBe(' ');
  expect(joinerPast(waiting, text, text.length, '& pikachu')).toBe(' ');
  expect(joinerPast(waiting, text, text.length, ' & pikachu')).toBe('');

  // Nothing in front of the first term.
  const first = { joiner: '', front: '', rest: '| group by family' };

  expect(joinerPast(first, first.rest, first.rest.length, 'p')).toBe('');
  expect(joinerPast(first, first.rest, first.rest.length, '&')).toBe('');

  // Nor inside the tail, with no tail there, or once the reader has typed in the box.
  expect(joinerPast(waiting, text, text.length - 1, 'p')).toBe(null);
  expect(joinerPast({ ...waiting, rest: '' }, 'shiny', 5, 'p')).toBe(null);
  expect(joinerPast(null, text, text.length, 'p')).toBe(null);
});

test('an `&` goes on waiting past spaces and an undo, and past nothing else typed or taken out', () => {
  const waiting = { joiner: ' & ', front: 'mew', rest: ' | group by family' };

  expect(stillWaits(waiting, 'mew  | group by family', false)).toBe(true);
  expect(stillWaits(waiting, 'mew | group by family', true)).toBe(true);
  expect(stillWaits(waiting, 'mew  | group by family', true)).toBe(true);
  expect(stillWaits(waiting, 'mew | group by family ', false)).toBe(true);
  expect(stillWaits({ ...waiting, rest: '' }, 'mew', true)).toBe(true);

  // The end of the word typed again, by itself or over a selection, which `mewtwo` can still follow.
  expect(stillWaits(waiting, 'mew | group by family', false)).toBe(false);

  for (const undone of [false, true]) {
    expect(stillWaits(waiting, 'me | group by family', undone)).toBe(false);
    expect(stillWaits(waiting, 'mewt | group by family', undone)).toBe(false);
    expect(stillWaits(waiting, 'mew & shiny | group by family', undone)).toBe(false);
    expect(stillWaits(waiting, 'mew | group by species', undone)).toBe(false);
    expect(stillWaits(waiting, 'mew | group by family, ', undone)).toBe(false);
    expect(stillWaits({ ...waiting, rest: '' }, 'mew & shiny', undone)).toBe(false);
  }
});

/** The box after `typed` goes in at the caret, which `|` marks in `text` and in what comes back. */
function type(text: string, typed: string) {
  const at = text.indexOf('|');
  const before = text.replace('|', '');
  const after = steppedOver(before, before.slice(0, at) + typed + before.slice(at), at + typed.length);

  return `${after.text.slice(0, after.caret)}|${after.text.slice(after.caret)}`;
}

test('a `)`, an `&` or a `,` typed in front of the `)` of an atom steps over it', () => {
  expect(type('iv(40-45|)', ')')).toBe('iv(40-45)|');
  expect(type('iv(40-45|)', '&')).toBe('iv(40-45)&|');
  expect(type('nickname(bob|)', ',')).toBe('nickname(bob),|');
  expect(type('nickname("bob"|)', '&')).toBe('nickname("bob")&|');

  // Whatever comes after the atom stays after it.
  expect(type('!iv(40-45|) & shiny', ')')).toBe('!iv(40-45)| & shiny');
  expect(type('lucky, iv(40-45|) & shiny', ',')).toBe('lucky, iv(40-45),| & shiny');
  expect(type('(iv(40-45|))', '&')).toBe('(iv(40-45)&|)');
});

test('an atom with no value yet keeps an `&` or a `,` between its brackets, and steps over a `)`', () => {
  expect(type('iv(|)', '&')).toBe('iv(&|)');
  expect(type('iv( |)', ',')).toBe('iv( ,|)');
  expect(type('nickname(|)', ')')).toBe('nickname()|');
});

test('a `)` goes in while a bracket is open, and steps over the one there once none is', () => {
  // IV Total taken after `(shiny & `, or `iv(` typed by hand inside `(shiny & )`: the box reads the same.
  expect(type('(shiny & iv(40-45|)', ')')).toBe('(shiny & iv(40-45)|)');
  expect(type('(shiny & iv(40-45)|)', ')')).toBe('(shiny & iv(40-45))|');
  expect(type('(shiny & iv(40-45)&lucky|)', ')')).toBe('(shiny & iv(40-45)&lucky)|');

  // A bracket in an atom's own value.
  expect(type('nickname(a(b|)', ')')).toBe('nickname(a(b)|)');
  expect(type('nickname(a(b)|)', ')')).toBe('nickname(a(b))|');
});

test('any other character, and one typed anywhere else, goes in as typed', () => {
  expect(type('iv(4|)', '0')).toBe('iv(40|)');
  expect(type('species(type|)', ':')).toBe('species(type:|)');

  // Not right in front of the `)`, or past it.
  expect(type('iv(40|-45)', '&')).toBe('iv(40&|-45)');
  expect(type('iv(40-45)|', ')')).toBe('iv(40-45))|');
  expect(type('iv(40-45)|', '&')).toBe('iv(40-45)&|');

  // An atom or a group typed whole by hand has no `)` until the reader writes it.
  expect(type('iv(40-45|', ')')).toBe('iv(40-45)|');
  expect(type('(pikachu,eevee|', ')')).toBe('(pikachu,eevee)|');

  // More than one character at once, or one in place of a selection, is no keystroke in front of the `)`.
  expect(type('iv(|)', '40)')).toBe('iv(40)|)');
  expect(steppedOver('iv(40-45)', 'iv(40))', 6)).toEqual({ text: 'iv(40))', caret: 6 });
});

test('each word is tinted by what it reads as, its category’s hue for a term', () => {
  const text = 'shiny & !fire,pikachu & cp1500- & costume(gofest)';
  const hue = (id: string) => CATEGORIES.find((category) => category.terms.some((term) => term.id === id))?.hue;

  expect(tints(text).map(({ start, end, kind, hue: tint }) => [text.slice(start, end), kind, tint])).toEqual([
    ['shiny', 'term', hue('shiny')],
    ['fire', 'term', hue('fire')],
    ['pikachu', 'name', undefined],
    ['cp1500-', 'range', undefined],
    ['costume(gofest)', 'atom', undefined],
  ]);

  // By its name in the list too, but where that is a tag in the export.
  const row = { ...ROWS[0], nickname: null, tags: ['Baby'] } as Row;

  expect(tints('baby')).toMatchObject([{ kind: 'term', hue: hue('eggsonly') }]);
  expect(tints('buddy & baby', [row])).toMatchObject([{ kind: 'range' }, { kind: 'name', hue: undefined }]);
});

test('a query half typed is still tinted, and its words are found where a caret would find them', () => {
  const text = '🐉 nick, (shiny & costume(go';

  expect(tints(text).map(({ start, end }) => text.slice(start, end))).toEqual(['🐉 nick', 'shiny', 'costume(go']);
  expect(read(text).error).toMatch(/costume\(.*never closed/);
});

/** The text with the row writing `chosen` taken at `caret`, the caret marked `▌`, for a text a `|` is part of. */
function takeAt(text: string, chosen: string) {
  const caret = text.indexOf('▌');
  const bare = text.replace('▌', '');
  const word = wordAt(bare, caret);
  const row = word === null ? undefined : offers(word, NOTHING, true).find((one) => one.writes === chosen);

  if (!word || !row) {
    throw new Error(`${chosen} is not offered at ${text}`);
  }

  const after = taken(bare, word, row);

  return `${after.text.slice(0, after.caret)}▌${after.text.slice(after.caret)}`;
}

test('a word right after a `|` is offered a view tail’s parts ahead of the catalogue', () => {
  const labels = (text: string) => offers(wordAt(text, text.length), NOTHING, true).map((row) => row.label);

  expect(labels('shiny | ').slice(0, 3)).toEqual(['Group by', 'Sort by', 'Status']);
  expect(labels('shiny | gr').slice(0, 2)).toEqual(['Group by', 'Grass']);
  expect(labels('shiny | s')[0]).toBe('Sort by');
  expect(labels('shiny | group b')[0]).toBe('Group by');
  expect(labels('shiny | sort by')[0]).toBe('Sort by');
  expect(labels('shiny | pika')).not.toContain('Group by');

  // Not after `&`, a comma or a `!`, and not after a `|` with something else in front of the word.
  expect(labels('shiny & ')).not.toContain('Group by');
  expect(labels('shiny | !')).not.toContain('Group by');
  expect(labels('shiny | (')).not.toContain('Group by');

  // Nor inside a bracket, where no tail can be, though one closed in front leaves the `|` at the top again.
  const at = (text: string) =>
    offers(wordAt(text.replace('▌', ''), text.indexOf('▌')), NOTHING, true).map((row) => row.label);

  expect(at('(shiny | ▌')).not.toContain('Group by');
  expect(at('(shiny | gr▌')).not.toContain('Group by');
  expect(at('(shiny | ▌)')).not.toContain('Group by');
  expect(at('(shiny | group by spe▌')).not.toContain('Species');
  expect(at('(shiny) | gr▌')[0]).toBe('Group by');

  // In a keyword already written only the keywords are offered, as any other row would take the fields along too.
  expect(at('shiny | gr▌oup by species')).toEqual(['Group by']);
  expect(at('| so▌rt by cp')).toEqual(['Sort by']);

  // Nor in front of a `|` the box starts with, which is after the caret rather than before it.
  expect(at('▌| sort by cp')).not.toContain('Group by');
});

test('a part’s keyword taken goes on to its fields or its orders, and one taken writes its word', () => {
  expect(takeAt('shiny | gr▌', 'group by ')).toBe('shiny | group by ▌');
  expect(takeAt('shiny | group by ▌', 'species')).toBe('shiny | group by species▌');
  expect(takeAt('shiny | group by species, sha▌', 'alignment')).toBe('shiny | group by species, alignment▌');
  expect(takeAt('shiny | sort by pok▌ | group by form', 'pokedex')).toBe('shiny | sort by pokedex▌ | group by form');

  // An order's `!` goes with it, and it is offered again once it is the word being swapped.
  expect(takeAt('shiny | sort by ▌!cp', 'hp')).toBe('shiny | sort by hp▌');
  expect(takeAt('shiny | sort by hp, ▌!cp', 'cp')).toBe('shiny | sort by hp, cp▌');

  // A keyword taken again from inside it leaves the fields or the order after it as they were.
  expect(takeAt('shiny | so▌rt by cp', 'sort by ')).toBe('shiny | sort by ▌cp');
  expect(takeAt('| gr▌oup by species, form', 'group by ')).toBe('| group by ▌species, form');
  expect(takeAt('| gr▌oup  by  species', 'group by ')).toBe('| group by ▌species');
});

test('a part’s fields are offered by their word or any word of their label, less those it names already', () => {
  const offered = (text: string) => offers(wordAt(text, text.length), NOTHING, false).map((row) => row.writes);

  expect(offered('| group by ')).toEqual([...GROUP_FIELDS.map(({ id }) => id), 'nothing']);
  expect(offered('| group by species, f')).toEqual(['family', 'form']);
  expect(offered('| group by form, species, ')).not.toContain('form');
  expect(offered('| group by sha')).toEqual(['alignment']);
  expect(offered('| group by giga')).toEqual(['max']);
  expect(offered('| sort by ')).toEqual([
    'recent',
    'favourite',
    'pokedex',
    'hp',
    'cp',
    'name',
    'ivs',
    'level',
    'shiny',
    'count',
  ]);
  expect(offered('| sort by c')).toEqual(['cp', 'count']);
  expect(offered('| sort by shiny, !cp, ')).not.toContain('cp');
  expect(offered('| sort by shiny, !cp, ')).not.toContain('shiny');
  expect(offered('| group by -')).toEqual([]);

  // The field the caret is in is the one being chosen, so it is offered again, typed whole or not.
  const at = (text: string) => offers(wordAt(text.replace('▌', ''), text.indexOf('▌')), NOTHING, false);

  expect(offered('| group by form')).toEqual(['form']);
  expect(at('| group by spec▌ies, form').map((row) => row.writes)).toEqual(['species']);
  expect(at('| group by form, spe▌').map((row) => row.writes)).toEqual(['species']);
});

test('a group part naming no field yet is offered `nothing` too, for no groups, and one naming fields is not', () => {
  const offered = (text: string) => offers(wordAt(text, text.length), NOTHING, false).map((row) => row.writes);

  expect(offered('| group by no')).toEqual(['nothing']);
  expect(offered('| group by species, ')).not.toContain('nothing');
  expect(offered('| sort by ')).not.toContain('nothing');
  expect(takeAt('filter(All Pokémon) | group by n▌', 'nothing')).toBe('filter(All Pokémon) | group by nothing▌');
});

test('a `!` in front of a sort key is offered the orders after it, and an order taken keeps it', () => {
  const offered = (text: string) => offers(wordAt(text, text.length), NOTHING, false).map((row) => row.writes);

  expect(offered('| sort by shiny, !')).toEqual([
    'recent',
    'favourite',
    'pokedex',
    'hp',
    'cp',
    'name',
    'ivs',
    'level',
    'count',
  ]);
  expect(offered('| sort by shiny, !c')).toEqual(['cp', 'count']);
  expect(takeAt('| sort by shiny, !c▌', 'cp')).toBe('| sort by shiny, !cp▌');
});

test('an order notes the way it will run, from low to high, or from high to low after a `!`', () => {
  const notes = (text: string) =>
    Object.fromEntries(offers(wordAt(text, text.length), NOTHING, false).map((row) => [row.writes, row.note]));

  expect(notes('| sort by ')).toMatchObject({
    recent: 'Newest first',
    cp: 'Lowest first',
    name: 'A to Z',
    shiny: 'Shiny last',
  });
  expect(notes('| sort by cp, ! ')).toMatchObject({
    recent: 'Oldest first',
    hp: 'Highest first',
    name: 'Z to A',
    shiny: 'Shiny first',
  });
  expect(notes('| sort by !cp, ')).toMatchObject({ hp: 'Lowest first' });
  expect(Object.values(notes('| group by ')).every((note) => note === undefined)).toBe(true);
});

test('Count’s help leaves which groups go first to its note', () => {
  const count = (text: string) =>
    offers(wordAt(text, text.length), NOTHING, false).find((row) => row.writes === 'count');

  expect(count('| group by species | sort by c')).toMatchObject({
    note: 'Smallest first',
    help: 'Orders the groups by how many they hold, while the results are grouped.',
  });
  expect(count('| group by species | sort by !c')?.note).toBe('Biggest first');
});

test('a sort part’s CP or HP is an order, with no number wanted after it as the range’s phrase would', () => {
  for (const text of ['shiny | sort by cp', '| sort by hp', '| group by species | sort by cp']) {
    expect(hint(text, wordAt(text, text.length)), text).toBeUndefined();
  }

  expect(takeAt('| sort by c▌', 'cp')).toBe('| sort by cp▌');

  // Right after a `|` it is still the range's phrase, a search that wants its number.
  expect(hint('shiny | cp', wordAt('shiny | cp', 'shiny | cp'.length))).toBeDefined();
});

test('a field or an order half typed is awaited before the box is read, and one typed whole is not', () => {
  const end = (text: string) => awaiting(text, text.length);

  expect([
    end('shiny | group by '),
    end('shiny | group by spe'),
    end('shiny | group by species, '),
    end('| sort by c'),
    end('| sort by !'),
    end('| sort by cp, '),
  ]).toEqual([true, true, true, true, true, true]);
  expect([
    end('shiny | group by species'),
    end('shiny | sort by cp'),
    end('shiny | sort by !cp'),
    end('shiny | group by nothing'),
    end('shiny | gr'),
    end('shiny | lucky'),
  ]).toEqual([false, false, false, false, false, false]);
});

test('the box reads a view tail off the end, and the search in front of it as it would be alone', () => {
  const box = readBox('shiny & 4* | group by species, form | sort by cp');

  expect(box.said).toEqual({ group: ['species', 'form'], sort: linkSort('-cp') });
  expect(box.tree).toEqual(read('shiny & 4*').tree);
  expect(readBox('shiny | lucky')).toEqual({ ...read('shiny | lucky'), said: {}, leftOut: [] });

  // A box holding a tail alone lays every Pokémon out its way, with nothing to put in the layout.
  expect(readBox(' | group by species')).toEqual({
    tree: null,
    error: null,
    said: { group: ['species'] },
    leftOut: [],
  });

  // A search refused is refused with its tail read all the same.
  expect(readBox('(pika | sort by cp')).toEqual({
    tree: null,
    error: 'A `(` is never closed',
    said: { sort: linkSort('-cp') },
    leftOut: [],
  });

  // A sort key with a sign the tail has no reading for is refused too, rather than searched for as a name.
  for (const front of ['shiny | sort by pokedex, -cp', '| sort by -cp']) {
    expect(readBox(`${front} | group by species`), front).toEqual({
      tree: null,
      error: '`-cp` is not a way to sort. Type `cp` (Lowest first) or `!cp` (Highest first)',
      said: { group: ['species'] },
      leftOut: [],
    });
  }

  // A part the tail refused stays search, though finishing drops the `&` that made it so.
  expect(readBox('x | group by species & | sort by hp')).toEqual({
    ...read('x | group by species'),
    said: { sort: linkSort('-hp') },
    leftOut: [],
  });

  // The game's own searches have no tail: there it is a name search, as `read` takes it.
  expect(read('shiny | group by species').tree).not.toEqual(read('shiny').tree);
});

test('a view tail is kept as it is while what was left half way in front of it is dropped', () => {
  expect(finished('shiny & | group by species')).toBe('shiny | group by species');
  expect(finished('shiny & cp  | sort by hp ')).toBe('shiny | sort by hp');
  expect(finished(' | group by species')).toBe('| group by species');
  expect(finished('shiny | group')).toBe('shiny | group');
});

test('finishing never turns a part the tail refused into one', () => {
  for (const text of [
    'shiny | sort by cp & ',
    'shiny | sort by cp & cp',
    'shiny | sort by cp,',
    'x | group by species & | sort by hp',
  ]) {
    expect(readBox(finished(text))).toEqual(readBox(text));
  }

  // Such a search keeps the joiner it ends in, so the next clause needs no other.
  expect(joined('shiny | sort by cp & ')).toBe('shiny | sort by cp & ');
});

test('a view tail is tinted a part at a time, and holds no word of the search', () => {
  const text = 'shiny | group by species, form | sort by cp';

  expect(tints(text).map(({ start, end, kind }) => [text.slice(start, end), kind])).toEqual([
    ['shiny', 'term'],
    ['group by species, form', 'view'],
    ['sort by cp', 'view'],
  ]);
});

test('an atom’s values are narrowed by the search, not by the view tail after it', () => {
  const text = 'shiny & costume() | group by species';
  const word = wordAt(text, 'shiny & costume('.length);

  expect(word === null ? null : restOf(text, word)).toEqual({ kind: 'term', id: 'shiny', negated: false });

  // A part the tail refused narrows them as the search it is, though finishing drops the `&` that made it so.
  const refused = 'costume() | group by species & | sort by hp';
  const at = wordAt(refused, 'costume('.length);

  expect(at === null ? null : restOf(refused, at)).toEqual({ kind: 'name', text: 'group by species', negated: false });
});

test('the list draws what is worth knowing about a term, and the keyboard is not told it twice', () => {
  const lists = [
    ...browse('').flatMap(({ opens }) => (opens === undefined ? [] : [browse(opens)])),
    ...['exraid', 'pika', 'kanto', '4*', 'x', 'fa', 'cp'].map((typed) => completions(typed)),
    ...['shiny | |', 'shiny | group by |', 'shiny | sort by |'].map((text) =>
      offers(wordAt(text.slice(0, -1), text.length - 1), NOTHING, true),
    ),
  ];

  for (const list of lists) {
    list.forEach((row, index) => {
      const drawn = [list[helpAt(list, index)]?.help, row.helpOn === 'kind' ? kindHelp(list) : undefined];

      expect(
        [...drawn, footerHelp(list, index)].filter((help) => help !== undefined),
        row.label,
      ).toEqual(row.help === undefined ? [] : [row.help]);
    });
  }

  // What a category shares is said once in a list of rows of many, on the first of its own.
  const sizes = completions('x');

  expect(sizes.filter((_row, index) => helpAt(sizes, index) === 0).map((row) => row.label)).toEqual(
    sizes.filter((row) => row.kind === 'Size').map((row) => row.label),
  );

  // A term's own is on its row in any list, and what a category shares is under its name.
  expect(completions('exraid')).toMatchObject([{ label: 'EX Raid', helpOn: 'row' }]);
  expect(browse('Origin').find(({ label }) => label === 'EX Raid')?.helpOn).toBe('row');
  expect(kindHelp(browse('Origin'))).toBeUndefined();

  for (const { label, help, terms } of CATEGORIES) {
    const own = new Set(terms.map((term) => term.label));
    const rows = browse(label).filter((row) => row.helpOn === 'row' && own.has(row.label));

    expect(kindHelp(browse(label)), label).toBe(help);
    expect(
      rows.map((row) => row.label),
      label,
    ).toEqual(terms.filter((term) => term.help !== undefined).map((term) => term.label));
  }
});

test('a row whose name does not say what it means says it on the row, where a finger finds it as well', () => {
  const rows = new Map(catalogue().map((row) => [row.label, row]));
  const unclear = [
    ...['Language Tag', 'Can Fuse', 'Exclusive Move', 'Adventure Effect', 'Weather Boosted', 'Photobomb', 'Plus Move'],
    ...['Quantity', 'Age', 'Buddy Candy Distance', 'Dynamax Moves', 'Gigantamax Moves'],
    ...['Max Attack Level', 'Max Guard Level', 'Max Spirit Level'],
    ...['Attack IV Bars', 'Defence IV Bars', 'HP IV Bars', 'Attack IV', 'Defence IV', 'HP IV'],
  ];

  expect(unclear.filter((label) => rows.get(label)?.helpOn !== 'row')).toEqual([]);

  // The two ways to ask for an IV are told apart by which of them the game can take, as Copy has it.
  const copied = (searches: string[]) => searches.filter((search) => copiesAs(search) !== null);
  const bars = Array.from({ length: 5 }, (_, bar) => `${bar}attack`);
  const exact = Array.from({ length: 16 }, (_, iv) => `attack(${iv})`);

  expect(rows.get('Attack IV Bars')?.help).toMatch(/from `0` to `4`\. The game can search by these/);
  expect(copied(bars)).toEqual(bars);
  expect(rows.get('Attack IV')?.help).toMatch(/from `0` to `15`\. Copy is off for most/);
  expect(copied(exact)).toEqual(['attack(0)', 'attack(15)']);
});

test('every range with a phrase has a row', () => {
  const offered = new Set(catalogue().map((row) => row.writes));

  for (const range of RANGES) {
    expect(offered.has(`${range.prefix}${range.suffix ?? ''}`) || range.prefix + (range.suffix ?? '') === '').toBe(
      true,
    );
  }
});

test('a name an atom would find others by is offered again in quotes, which finds it alone', () => {
  const owned: Owned = {
    form: ['A', 'Alola', 'R'],
    costume: ['Anniversary', 'One Year Anniversary', 'Holiday 2016'],
    tag: ['Keep', 'Keepers'],
  };
  const rows = (text: string) => everyAt(text, owned).map((row) => [row.label, row.writes]);

  // Right under the plain row, and only where the plain value would find another name in the list too.
  expect(rows('form(|')).toEqual([
    ['A', 'A)'],
    ['Only "A"', '"A")'],
    ['Alola', 'Alola)'],
    ['R', 'R)'],
  ]);
  expect(rows('costume(|').map(([label]) => label)).toEqual([
    'Anniversary',
    'Only "Anniversary"',
    'One Year Anniversary',
    'Holiday 2016',
  ]);

  // A tag is found by its start, so `Keep` wants one and `Keepers` does not.
  expect(rows('tag(|').map(([label]) => label)).toEqual(['Keep', 'Only "Keep"', 'Keepers']);
  expect(everyAt('tag(|', owned)[1]?.help).toBe('Only Keep, not names starting with it.');
  expect(everyAt('form(|', owned)[1]?.help).toBe('Only A, not names holding it.');

  // Taking one writes the name as the list spells it, in quotes, and closes the atom.
  expect(take('form(|', '"A")', owned)).toBe('form("A")|');
  expect(take('form(|)', '"A"', owned)).toBe('form("A")|');
  expect(take('species(mew|)', '"Mew"')).toBe('species("Mew")|');
  expect(offeredAt('species(pikachu|)').map((row) => row.label)).toEqual(['Pikachu']);
  expect(everyAt('species(pikachu|)').some(isExact)).toBe(false);
});

test('a name is offered in quotes only where that finds no other name in the list', () => {
  const [row] = ROWS;
  const alike = ['Ace%', '~Ace%', 'José', 'Jose', 'Bob Al', 'BobAl', 'Keep', 'Keep~'];
  const names = [...alike, 'Bee', 'Bee Two', 'Keepers'];
  const owned: Owned = { nickname: names, tag: names };

  // What each row in quotes finds among the names, by the name its label gives.
  const found = (text: string, holding: (name: string) => Partial<Row>) =>
    everyAt(text, owned)
      .filter(isExact)
      .map(({ label, writes: value }) => {
        const { tree } = read(`${text.slice(0, text.indexOf('(') + 1)}${value}`);

        return [
          label,
          names.filter((name) => tree !== null && row && JUDGE(tree, { ...row, ...holding(name) }) === 'yes'),
        ];
      });

  const nicknamed = (nickname: string) => ({ nickname });
  const tagged = (tag: string) => ({ tags: [tag] });
  const alone = (of: string[]) => of.map((name) => [`Only "${name}"`, [name]]);

  expect(found('nickname(|', nicknamed)).toEqual(alone(['Bee']));
  expect(found('nickname("|', nicknamed)).toEqual(alone(['Bee', 'Bee Two', 'Keepers']));

  // A tag is compared as written, so in quotes each finds itself alone.
  expect(found('tag(|', tagged)).toEqual(alone(['Keep', 'Bee']));
  expect(found('tag("|', tagged)).toEqual(alone(names));

  // In quotes the game master's name finds a form as well: `"S"` finds Lugia's Apex form, and `"Hero"` Zacian's.
  const formed = (form: string[]) => everyAt('form("|', { form }).map(({ label }) => label);

  expect(formed(['Apex', 'S', 'R'])).toEqual(['Only "Apex"', 'Only "R"']);
  expect(formed(['Hero', 'Hero of Many Battles'])).toEqual(['Only "Hero of Many Battles"']);
  expect(formed(['Hero', 'S'])).toEqual(['Only "Hero"', 'Only "S"']);

  // Every name keeps its plain row.
  expect(offeredAt('nickname(|', owned).map(({ label }) => label)).toEqual(names);

  // A species' sign is part of its name in quotes, where a nickname's is not, so each Nidoran is found alone.
  for (const atom of ['species', 'family']) {
    expect(everyAt(`${atom}("nidoran|`).map(({ label }) => label)).toEqual(['Only "Nidoran♀"', 'Only "Nidoran♂"']);
  }
});

test('names told apart by punctuation alone are each offered, and none in quotes, which find them all', () => {
  const names = ['Trade', 'Trade!', 'Trade later', '(Trade)', '☆', '☆!'];
  const [holder] = ROWS;
  const rows = holder ? names.map((name) => ({ ...holder, tags: [name], nickname: name })) : [];
  const owned = ownedBy(rows);

  expect(owned).toMatchObject({ tag: expect.arrayContaining(names), nickname: expect.arrayContaining(names) });

  // A tag that opens with punctuation is offered only in quotes, as no start of its name fits between the brackets.
  for (const [atom, offered] of [
    ['tag', names.filter((name) => name !== '(Trade)')],
    ['nickname', names],
  ] as const) {
    const labels = (text: string) => everyAt(`${atom}(${text}|`, { [atom]: names }).map(({ label }) => label);

    expect(labels(''), atom).toEqual(offered);
    expect(labels('"'), atom).toEqual(['Only "Trade later"']);
  }

  expect(everyAt('#trade|', owned).map(({ label }) => label)).toEqual(expect.arrayContaining(['Trade', 'Trade!']));
  expect(everyAt('tag(|', { tag: ['Trade!'] })[0]).toMatchObject({
    label: 'Trade!',
    writes: 'Trade)',
    help: 'Finds every tag that starts with `Trade`.',
  });
});

test('a background whose name others hold is offered alone too, off the names the game master has', () => {
  const owned = possible(DATA);
  const labels = (text: string) => everyAt(text, owned).map((row) => row.label);

  expect(labels('background(lego 2026|')).toEqual(['LEGO 2026', 'Only "LEGO 2026"', 'LATW Nihilego 2026']);
  expect(labels('background(barcelona|')).toEqual(['Barcelona City Safari 2023']);
  expect(take('background(lego 2026|', '"LEGO 2026")', owned)).toBe('background("LEGO 2026")|');
});

test('a name is offered in quotes too where its atom, comparing as it searches, finds another by it', () => {
  const labels = (text: string, owned?: Owned) => everyAt(text, owned).map((row) => row.label);

  // A family is found by the start of a name and a species by any part of it, so only `species(abra)` finds Kadabra.
  expect(labels('family(abra|')).toEqual(['Abra', 'Kadabra', 'Crabrawler']);
  expect(labels('species(abra|')).toEqual(['Abra', 'Only "Abra"', 'Kadabra', 'Crabrawler']);
  expect(labels('family(mew|')).toEqual(['Mew', 'Only "Mew"', 'Mewtwo']);

  // An event is found with the spaces left out, and a costume word by word.
  const names = ['GO Fest', 'Gofest 2026'];

  expect(labels('event(|', { event: names })).toEqual(['GO Fest', 'Only "GO Fest"', 'Gofest 2026']);
  expect(labels('costume(|', { costume: names })).toEqual(names);

  // A hyphen is found by a space, so `ace b` finds both of these.
  expect(labels('nickname(|', { nickname: ['Ace B', 'Ace-B Two'] })).toEqual(['Ace B', 'Only "Ace B"', 'Ace-B Two']);

  // A tag of signs alone is the start only of those written with them.
  expect(labels('tag(|', { tag: ['🔥', 'Keep', 'Upkeep'] })).toEqual(['🔥', 'Keep', 'Upkeep']);
  expect(labels('tag(|', { tag: ['🔥', 'Keep', '🔥🔥'] })).toEqual(['🔥', 'Only "🔥"', 'Keep', '🔥🔥']);
});

test('a country is offered where its atom finds it, by an everyday name as well', () => {
  const country = ['United States', 'Australia', 'Ukraine', 'United Kingdom', 'Russia', 'South Korea'];
  const labels = (text: string, owned: Owned = { country }) => everyAt(text, owned).map((row) => row.label);

  expect(labels('country(|')).toEqual(country);
  expect(labels('country(u|')).toEqual(['United States', 'Ukraine', 'United Kingdom']);
  expect(labels('country(us|')).toEqual(['United States']);
  expect(labels('country(uk|')).toEqual(['United Kingdom']);
  expect(labels('country(korea|')).toEqual(['South Korea']);
  expect(labels('country(stral|')).toEqual([]);
  expect(take('country(uk|)', 'United Kingdom', { country })).toBe('country(United Kingdom)|');

  // One whose name starts a word of another's is offered alone too.
  const guineas = { country: ['Papua New Guinea', 'Guinea', 'Niger', 'Nigeria'] };

  expect(labels('country(|', guineas)).toEqual([
    'Papua New Guinea',
    'Guinea',
    'Only "Guinea"',
    'Niger',
    'Only "Niger"',
    'Nigeria',
  ]);
  expect(labels('country("ni|', guineas)).toEqual(['Only "Niger"', 'Only "Nigeria"']);
});

test('a country’s rows find the Pokémon they say, whatever is typed of one', () => {
  const country = [...new Set(NAMES.values())];
  const [row] = ROWS;

  if (!row) {
    throw new Error('the fixture has no Pokémon');
  }

  const found = (value: string) => {
    const { tree, error } = read(`country(${value}`);

    return error ?? country.filter((name) => tree && JUDGE(tree, { ...row, country: name }) === 'yes');
  };

  // In quotes each finds itself and no other.
  for (const { label, writes: value } of everyAt('country("|', { country })) {
    expect([label, found(value)]).toEqual([label, [label.slice('Only "'.length, -1)]]);
  }

  // What is offered for a part of a name, or an everyday one, is what the atom finds by it.
  for (const typed of ['uk', 'us', 'usa', 'america', 'uae', 'turkey', 'korea', 'guinea', 'st', 'island', 'a']) {
    const offered = everyAt(`country(${typed}|`, { country }).filter(({ label }) => !label.startsWith('Only'));

    expect([typed, offered.map(({ label }) => label).toSorted()]).toEqual([
      typed,
      [found(`${typed})`)].flat().toSorted(),
    ]);
  }
});

test('a regional form is offered whichever way its region is typed', () => {
  const owned: Owned = { form: ['N', 'Alolan', 'Galarian', 'Paldean Aqua'] };
  const labels = (text: string) => everyAt(text, owned).map((row) => row.label);

  expect(labels('form(alola|')).toEqual(['Alolan']);
  expect(labels('form(alolan|')).toEqual(['Alolan']);
  expect(labels('form("alola|')).toEqual(['Only "Alolan"']);
  expect(labels('form(galarian|')).toEqual(['Galarian']);
  expect(labels('form(paldea a|')).toEqual(['Paldean Aqua']);

  // Typed whole either way, it leads the forms that only start with it.
  const galarian: Owned = { form: ['Galarian Zen', 'Galarian'] };

  for (const typed of ['galar', 'galarian']) {
    expect(everyAt(`form(${typed}|`, galarian).map((row) => row.label)).toEqual([
      'Galarian',
      'Only "Galarian"',
      'Galarian Zen',
    ]);
  }

  // `form(n)` finds the `n` of Alolan too, so Unown's N is offered in quotes as well.
  expect(labels('form(n|').slice(0, 2)).toEqual(['N', 'Only "N"']);
  expect(everyAt('form(|', { form: ['N', 'Alolan'] }).map((row) => row.label)).toEqual(['N', 'Only "N"', 'Alolan']);
});

test('a form is offered while its name on the Pokédex page is typed, wherever the atom finds it by that', () => {
  const named = ['Burmy', 'Giratina', 'Flabébé', 'Squawkabilly', 'Darmanitan', 'Tauros'];
  const owned = possible({ ...DATA, forms: DATA.forms.filter(({ species }) => named.includes(species)) });
  const labels = (text: string, from = owned) => everyAt(text, from).map((row) => row.label);

  expect(labels('form(plant c|')).toEqual(['Plant']);
  expect(labels('form(plant cloak|)')).toEqual(['Plant']);
  expect(labels('form("Plant Cl|')).toEqual(['Only "Plant"']);
  expect(labels('form(origin f|')).toEqual(['Origin']);
  expect(labels('form(aqua b|')).toEqual(['Paldean Aqua']);
  expect(labels('form(zen m|')).toEqual(['Galarian Zen', 'Zen', 'Only "Zen"']);

  // One title is two names there, a flower's and a Squawkabilly's.
  expect([labels('form(blue f|'), labels('form(blue pl|')]).toEqual([['Blue'], ['Blue']]);

  // Nor is it offered by a word the atom would not find it by, or one that is not its name.
  for (const typed of ['cl', 'cloak', 'forme', 'plant f', 'plants', 'origin c']) {
    expect(labels(`form(${typed}|`), typed).toEqual([]);
  }

  const every = possible(DATA);

  // Lycanroc's Dusk and Arceus's Ice are not what these begin, though each is their first word.
  expect(labels('form(dusk m|', every)).toEqual(['Dusk Mane']);
  expect(labels('form(ice r|', every)).toEqual(['Ice Rider']);

  // Each form the game master has, by its own name there, and none that the atom does not find by that name.
  const forms = DATA.forms.filter(({ form, costume }) => form !== null && !costume);
  const titleOf = ({ species, form }: (typeof forms)[number]) => formWords(species, form ?? '');

  for (const one of forms) {
    const shown = formShown(one.dex, one.form) ?? '';

    if (fold(shown) !== '') {
      const found = forms.filter((form) => inForm(textNeedle(shown), form)).map(titleOf);
      const offered = everyAt(`form(${shown}|`, every).filter((row) => !isExact(row));

      expect(
        offered.map((row) => row.label),
        shown,
      ).toContain(titleOf(one));

      expect(found, shown).toEqual(expect.arrayContaining(offered.map((row) => row.label)));
    }
  }
});

test('an atom whose quote is open is offered only the names in quotes, and a filter is offered none', () => {
  const owned: Owned = { form: ['A', 'Alola', 'R'] };

  expect(everyAt('form("|', owned).map((row) => row.writes)).toEqual(['"A")', '"Alola")', '"R")']);
  expect(everyAt('form("al|', owned).map((row) => row.label)).toEqual(['Only "Alola"']);
  expect(take('form("al|', '"Alola")', owned)).toBe('form("Alola")|');
  expect(everyAt('form(“al|', owned)).toEqual(everyAt('form("al|', owned));

  expect(everyAt('filter(|', { filter: ['Nundo', 'Nundo 2'] } as Owned).some(isExact)).toBe(false);
});

test('an exact row finds the name it is offered for, punctuation and all', () => {
  const owned: Owned = { nickname: ['Bob&Al', 'Bob&Al 2'] };
  const exact = everyAt('nickname(|', owned).find(isExact);

  expect(exact).toMatchObject({ label: 'Only "Bob&Al"', writes: '"Bob Al")' });

  const tree = read('nickname("Bob Al")').tree;
  const [row] = ROWS;
  const asked = (nickname: string) => (tree === null || row === undefined ? null : JUDGE(tree, { ...row, nickname }));

  expect(asked('Bob&Al')).toBe('yes');
  expect(asked('Bob&Al 2')).toBe('no');
});

test.each(Object.keys(PUNCTUATION))('the row for a nickname with `%s` between two letters finds it', (character) => {
  const nickname = `Hey${character}Yo`;
  const [row] = everyAt('nickname(|', { nickname: [nickname] });
  const { tree } = read(`nickname(${row?.writes}`);

  expect(row?.label).toBe(nickname);
  expect(tree !== null && ROWS[0] && JUDGE(tree, { ...ROWS[0], nickname })).toBe('yes');
});

test('every row for a tag finds it, and one in quotes finds it alone', () => {
  const quotedOrSigned = ['!Best', '"Ace"', '"Ace', 'Trade', 'Trade!', 'Trade later'];
  const names = ['Keep', '★Keep', 'José', 'PvP:Great', 'PvP:Ultra', 'My Tag', 'MyTag', ...quotedOrSigned];
  const [holder] = ROWS;

  const finds = (search: string) => {
    const { tree, error } = read(search);

    return error ?? names.filter((tag) => tree && holder && JUDGE(tree, { ...holder, tags: [tag] }) === 'yes');
  };

  // Both quoted tags are one name to an atom.
  const aces = ['"Ace"', '"Ace'];

  for (const { label, writes: value } of everyAt('tag(|', { tag: names })) {
    const [, only] = /^Only "(.*)"$/.exec(label) ?? [];

    if (only === undefined) {
      expect(finds(`tag(${value}`), label).toContain(label);
    } else {
      expect(finds(`tag(${value}`), label).toEqual(aces.includes(only) ? aces : [only]);
    }
  }

  for (const name of names) {
    const row = everyAt('#|', { tag: [name] }).find(({ label }) => label === name);

    expect(row === undefined ? null : finds(row.writes), name).toEqual(
      name === '!Best' ? null : expect.arrayContaining([name]),
    );
  }
});

test('every row for a name of nothing but signs finds it, and one in quotes finds it alone', () => {
  const names = ['☆☆', '☆☆☆', '☂&☂', '"~"', '~~', 'Plain Jane'];
  const rows = everyAt('nickname(|', { nickname: names });

  const finds = (value: string) => {
    const { tree, error } = read(`nickname(${value}`);

    return error ?? names.filter((nickname) => tree && ROWS[0] && JUDGE(tree, { ...ROWS[0], nickname }) === 'yes');
  };

  expect(rows.map((row) => [row.label, finds(row.writes)])).toEqual([
    ['☆☆', ['☆☆', '☆☆☆']],
    ['Only "☆☆"', ['☆☆']],
    ['☆☆☆', ['☆☆☆']],
    ['☂&☂', ['☂&☂']],
    ['"~"', ['"~"', '~~']],
    ['Only ""~""', ['"~"']],
    ['~~', ['~~']],
    ['Plain Jane', ['Plain Jane']],
  ]);
});

test('two nicknames that differ only by a quote at their end are one name in an export', () => {
  const blank = { costume: null, form: null, tags: [], country: null, events: [], ball: null, backgroundName: null };
  const owned = ownedBy(
    ['"Ace', '"Ace"', 'ace', '"Ace" Jr'].map((nickname) => ({ ...blank, nickname })) as unknown as Parameters<
      typeof ownedBy
    >[0],
  );

  expect(owned.nickname).toEqual(['"Ace', '"Ace" Jr']);
  expect(everyAt('nickname(|', owned).map((row) => row.writes)).toEqual(['Ace)', '"Ace")', 'Ace" Jr)']);
});

test('a name with a quote at either end is offered without it, so its plain row is no exact one', () => {
  const owned: Owned = { nickname: ['"Ace', '"Ace"', '"Ace" Jr'] };

  expect(everyAt('nickname(|', owned).map((row) => row.writes)).toEqual(['Ace)', '"Ace")', 'Ace" Jr)']);
  expect(everyAt('nickname(|', { nickname: ['“Ace”'] }).map((row) => row.writes)).toEqual(['Ace)']);

  for (const row of everyAt('nickname(|', owned)) {
    expect({ writes: row.writes, error: read(`nickname(${row.writes}`).error }).toEqual({
      writes: row.writes,
      error: null,
    });
  }
});

test('arrowing past either end of the rows lands on what was typed before wrapping to the other end', () => {
  // Three rows, and the slot of the typed text at -1.
  expect([-1, 0, 1, 2].map((active) => stepped(active, 1, 3))).toEqual([0, 1, 2, -1]);
  expect([-1, 0, 1, 2].map((active) => stepped(active, -1, 3))).toEqual([2, -1, 0, 1]);

  // One row is two slots, and a step either way is the other one.
  expect([stepped(-1, 1, 1), stepped(0, 1, 1), stepped(-1, -1, 1), stepped(0, -1, 1)]).toEqual([0, -1, 0, -1]);
});

test('Tab walks from what was typed down the rows and out of the box, and Shift+Tab back up the same way', () => {
  // Three rows, and the slot of the typed text at -1. `undefined` is the focus leaving the box.
  expect([-1, 0, 1, 2].map((active) => tabbed(active, false, 3))).toEqual([0, 1, 2, undefined]);
  expect([-1, 0, 1, 2].map((active) => tabbed(active, true, 3))).toEqual([undefined, -1, 0, 1]);

  // With no list open, Tab leaves the box either way, as it always has.
  expect([tabbed(-1, false, 0), tabbed(-1, true, 0)]).toEqual([undefined, undefined]);
});

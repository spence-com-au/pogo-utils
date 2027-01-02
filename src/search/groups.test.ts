/**
 * The matches gathered into groups, from the made-up PGSharp export the converter is tested on: which Pokémon share a
 * card, what the card is called, the order the cards go in, and the picture each is drawn with.
 */

import { sprites } from '../pokedex/pictures.js';
import { ICON_BASE } from '../pokemon/pogo-assets.js';
import { NOW, ROWS } from '../testing/export.js';
import { DATA } from '../testing/game-master.mts';
import { keys, treeOf } from '../testing/search.js';
import type { Row } from '../inventory/snapshot.mts';
import { drawnBy, groupsOf as grouped, hasPicture, labelOf, sampleOf, type ResultsGroup } from './groups.js';
import { judging } from './judge.js';
import { resultsOf } from './results.js';
import type { GroupField } from './view.js';
import { expect, test } from 'vitest';

/** A results group as its card reads: the label, then how many it holds. */
const card = ({ label, rows }: ResultsGroup) => `${label.map(({ text: word }) => word).join(' · ')} ×${rows.length}`;

/** `rows` in groups by `fields`, in a sort written as a link writes it, `number,shiny,-cp`. */
const groupsOf = (rows: readonly Row[], fields: readonly GroupField[], sort: string) =>
  grouped(rows, fields, keys(sort));

/** The cards the fixture groups into by `fields`, in `sort`'s order. */
const cards = (fields: readonly GroupField[], sort = 'recent') => groupsOf(ROWS, fields, sort).map(card);

/** The fixture's row at `index`, as the export numbers them from 1. */
function row(index: number): Row {
  const found = ROWS.find((one) => one.index === index);

  if (!found) {
    throw new Error(`the fixture has no row ${index}`);
  }

  return found;
}

/** A label as it reads, of a row with `fields` set over the fixture's first Pokémon, a plain male Pikachu. */
const named = (fields: readonly GroupField[], over: Partial<Row> = {}) =>
  labelOf({ ...row(1), ...over }, fields)
    .map(({ text: word }) => word)
    .join(' · ');

test('the Pokémon that agree on every field picked share a card, which counts them', () => {
  // Recent, the newest catch's group first: the two Pikachu share one, wherever the second sorts on its own.
  expect(cards(['species'])).toEqual([
    'Sinistea ×1',
    'Pikachu ×2',
    'Dragonite ×1',
    'Flabébé ×1',
    'Deoxys ×1',
    'Sylveon ×1',
    'Marowak ×1',
    'Charmander ×1',
    'Unown ×1',
    'Venusaur ×1',
    'Unknown species ×1',
  ]);

  // Adding the costume parts them: one wears none, so its card says nothing of it.
  const parted = cards(['species', 'costume']);

  expect(parted).toContain('Pikachu ×1');
  expect(parted).toContain('Pikachu · GO Fest 2026 Cap Red ×1');
});

test('an ordinary value says nothing unless the card would say nothing at all', () => {
  expect(cards(['costume'])).toEqual([
    'Halloween 2026 ×1',
    'GO Fest 2026 Cap Red ×1',
    'No costume ×9',
    'November 2018 ×1',
  ]);

  expect(cards(['shiny'])).toEqual(['Not shiny ×11', 'Shiny ×1']);
  expect(cards(['size'])).toEqual(['Average size ×8', 'XXS ×1', 'XL ×2', 'XXL ×1']);
  expect(cards(['alignment'])).toEqual(['Not shadow or purified ×10', 'Purified ×1', 'Shadow ×1']);
  expect(cards(['max'])).toEqual(['Not Dynamax or Gigantamax ×10', 'Dynamax ×1', 'Gigantamax ×1']);
  expect(cards(['lucky'])).toEqual(['Not lucky ×11', 'Lucky ×1']);
  expect(cards(['background'])).toEqual([
    'No background ×10',
    'Season 19 Delightful Days 2025 ×1',
    'Barcelona City Safari 2023 ×1',
  ]);

  // Every ordinary value picked is named where none of them says anything.
  expect(named(['costume', 'shiny'])).toBe('No costume · Not shiny');
  expect(named(['species', 'costume', 'shiny'])).toBe('Pikachu');
  expect(named(['costume', 'shiny'], { shiny: true })).toBe('Shiny');
});

test('a family is one card for every species in it, named after the species its id names', () => {
  const sylveon = row(7);
  const eevee: Row = { ...sylveon, index: 100, species: 'Eevee', dex: 133, number: 133 };
  const pichu: Row = { ...row(1), index: 101, species: 'Pichu', dex: 172, number: 172 };
  const raichu: Row = { ...row(1), index: 102, species: 'Raichu', dex: 26, number: 26, form: 'Alola' };

  expect(groupsOf([sylveon, eevee, row(1), pichu, raichu], ['family'], 'number').map(card)).toEqual([
    'Pikachu family ×3',
    'Eevee family ×2',
  ]);

  // Beside the species the family says nothing more, so it splits nothing the species does not.
  expect(named(['family', 'species'], pichu)).toBe('Pichu');
  expect(named(['family', 'shiny'], pichu)).toBe('Pikachu family');
  expect(named(['family'], { family: null })).toBe('Unknown family');

  // The card draws the species the family is named after, or without that one the first it has in the Pokédex.
  const drawnAs = (rows: readonly Row[]) =>
    groupsOf(rows, ['family'], 'number').map((one) => [hasPicture(one, ['family']), sampleOf(one, ['family']).species]);

  expect(drawnAs([pichu, raichu, row(1)])).toEqual([[true, 'Pikachu']]);
  expect(drawnAs([pichu, raichu])).toEqual([[true, 'Raichu']]);

  // A card of one species is drawn as that species, not the one the family is named after.
  const [group] = groupsOf([raichu], ['family', 'form'], 'recent');

  expect(group && sampleOf(group, ['family', 'form'])).toMatchObject({ species: 'Raichu', dex: 26, form: 'Alola' });
});

test('a form is worked into the name beside the species, and is a word of its own without it', () => {
  expect(named(['species', 'form'], { species: 'Marowak', form: 'Alola' })).toBe('Alolan Marowak');
  expect(named(['species', 'form'], { species: 'Unown', form: 'R' })).toBe('Unown (R)');
  expect(named(['species'], { species: 'Marowak', form: 'Alola' })).toBe('Marowak');
  expect(named(['form'], { species: 'Tauros', form: 'Paldea Aqua' })).toBe('Paldean Aqua');
  expect(named(['form', 'region'], { species: 'Marowak', form: 'Alola' })).toBe('Alolan · Alola');

  expect(cards(['form'])).toEqual([
    'Antique ×1',
    'Normal form ×6',
    'Blue ×1',
    'Attack ×1',
    'Alolan ×1',
    'R ×1',
    'Unknown form ×1',
  ]);
});

test('two forms the game master gives one name are a group each, where they are shown by two', () => {
  const formed = (index: number, species: string | null, form: string | null): Row => ({
    ...row(1),
    index,
    species,
    form,
  });

  const rows = [
    formed(100, 'Lugia', 'S'),
    formed(101, 'Unown', 'S'),
    formed(102, 'Raikou', 'S'),
    formed(103, 'Zacian', 'Hero'),
    formed(104, 'Zamazenta', 'Hero'),
    formed(105, 'Palafin', 'Hero'),

    // Unown's `?` is not the group of what the export cannot settle.
    formed(106, 'Unown', 'Question Mark'),
    formed(107, null, null),
  ];

  expect(groupsOf(rows, ['form'], 'name').map(card)).toEqual([
    'Apex ×1',
    'Hero ×1',
    'Hero of Many Battles ×2',
    '? ×1',
    'S ×2',
    'Unknown form ×1',
  ]);
});

test('a screen reader is told the words for a form shown as a mark', () => {
  const unown = { ...row(1), species: 'Unown', form: 'Exclamation Point' };

  expect(labelOf(unown, ['form'])).toEqual([{ text: '!', spoken: 'Exclamation Point' }]);
  expect(labelOf(unown, ['species', 'form'])).toEqual([{ text: 'Unown (!)', spoken: 'Unown (Exclamation Point)' }]);
});

test("Name puts Spinda's patterns in the order of their numbers", () => {
  const patterns = ['09', '00', '01'].map((form, at): Row => ({ ...row(1), index: 100 + at, species: 'Spinda', form }));

  expect(groupsOf(patterns, ['form'], 'name').map(card)).toEqual(['Pattern 1 ×1', 'Pattern 2 ×1', 'Pattern 10 ×1']);
});

test('each field is read off the Pokémon in the words the card can hold', () => {
  expect(named(['species', 'shiny', 'gender', 'size', 'alignment', 'lucky'], row(2))).toBe('Marowak · Shiny · ♀ · XL');
  expect(named(['species', 'shiny', 'gender', 'size', 'alignment', 'lucky'], row(5))).toBe(
    'Charmander · ♂ · XL · Shadow',
  );
  expect(named(['species', 'gender', 'lucky'], row(4))).toBe('Deoxys · Lucky');
  expect(named(['species', 'background'], row(2))).toBe('Marowak · Barcelona City Safari 2023');

  // Dynamax and Gigantamax are cards apart, and a Pokémon that is neither says nothing of it.
  expect(named(['species', 'max'], { max: 'dynamax' })).toBe('Pikachu · Dynamax');
  expect(named(['species', 'max'], { max: 'gigantamax' })).toBe('Pikachu · Gigantamax');
  expect(named(['species', 'max'])).toBe('Pikachu');

  // A mark is told to a screen reader in words.
  expect(labelOf(row(2), ['gender'])).toEqual([{ text: '♀', spoken: 'Female' }]);
  expect(labelOf(row(1), ['gender'])).toEqual([{ text: '♂', spoken: 'Male' }]);

  // A species with no gender says nothing of it, as an ordinary value does, and names it only on a card of its own.
  expect(named(['species', 'gender'], row(3))).toBe('Unown');
  expect(named(['gender'], row(3))).toBe('Genderless');

  // Eternatus, which no gender search finds, has no gender mark either, so it shares Unown's card.
  const eternatus: Row = { ...row(3), index: 14, species: 'Eternatus', dex: 890, gender: 'none' };

  expect(groupsOf([row(3), eternatus], ['gender'], 'recent').map(card)).toEqual(['Genderless ×2']);
});

/** Each group of `rows` by `field`, as its label and the numbers of its Pokémon, beside what `search` finds for it. */
function besideSearch(rows: readonly Row[], field: GroupField, search: (label: string) => string) {
  const judge = judging({ rows, data: DATA, now: NOW });

  return groupsOf(rows, [field], 'recent').map(({ label: [word], rows: held }) => {
    const results = resultsOf(treeOf(search(word?.text ?? '')), rows, judge);

    return {
      label: word?.text,
      held: held.map(({ index }) => index).toSorted((one, two) => one - two),
      found: 'matches' in results ? results.matches.map(({ index }) => index).toSorted((one, two) => one - two) : null,
    };
  });
}

test('a star rating holds what its search finds, at the bottom and the top of each', () => {
  // Out of 45: the most and the least each rating takes.
  const totals = [0, 22, 23, 29, 30, 36, 37, 44, 45];
  const rows = totals.map((total, at): Row => {
    const attack = Math.min(total, 15);
    const defense = Math.min(total - attack, 15);

    return { ...row(1), index: 100 + at, iv: { attack, defense, stamina: total - attack - defense } };
  });
  const groups = besideSearch(rows, 'stars', (label) => label.replace(' ★', '*'));

  expect(groups.map(({ label }) => label)).toEqual(['0 ★', '1 ★', '2 ★', '3 ★', '4 ★']);
  expect(groups.map(({ held }) => held)).toEqual([[100, 101], [102, 103], [104, 105], [106, 107], [108]]);
  expect(groups.map(({ found }) => found)).toEqual(groups.map(({ held }) => held));

  // The mark is told to a screen reader in words.
  expect(labelOf({ ...row(1), iv: { attack: 15, defense: 15, stamina: 15 } }, ['stars'])).toEqual([
    { text: '4 ★', spoken: '4 stars' },
  ]);
  expect(labelOf({ ...row(1), iv: { attack: 15, defense: 8, stamina: 0 } }, ['stars'])).toEqual([
    { text: '1 ★', spoken: '1 star' },
  ]);
});

test('a year holds what its search finds, which goes by the year in UTC', () => {
  const rows = ['2020-12-31T23:59:59Z', '2021-01-01T00:00:00Z', '2020-01-01T00:00:00Z'].map((caught, at): Row => ({
    ...row(1),
    index: 100 + at,
    caught: Date.parse(caught),
  }));
  const groups = besideSearch([...rows, ...ROWS], 'year', (label) => `year${label}`);

  expect(groups.find(({ label }) => label === '2020')?.held).toEqual(expect.arrayContaining([100, 102]));
  expect(groups.find(({ label }) => label === '2021')?.held).toContain(101);
  expect(groups.map(({ found }) => found)).toEqual(groups.map(({ held }) => held));
});

test('a regional form is in the region it is named for, and any other Pokémon in its species’', () => {
  const raichu = { species: 'Raichu', dex: 26 };
  const inRegion = (over: Partial<Row>) => named(['region'], over);

  expect(inRegion({ ...raichu, form: null })).toBe('Kanto');
  expect(inRegion({ ...raichu, form: 'Alola' })).toBe('Alola');
  expect(inRegion({ species: 'Darmanitan', dex: 555, form: 'Galarian Zen' })).toBe('Galar');
  expect(inRegion({ species: 'Tauros', dex: 128, form: 'Paldea Aqua' })).toBe('Paldea');

  // The game finds this one under Alola as well, where its species is from.
  expect(inRegion({ species: 'Decidueye', dex: 724, form: 'Hisuian' })).toBe('Hisui');
  expect(inRegion({ species: 'Decidueye', dex: 724, form: null })).toBe('Alola');

  // A species of Hisui itself, which shares its generation with Galar's.
  expect(inRegion({ species: 'Kleavor', dex: 900, form: null })).toBe('Hisui');

  // No region's search finds Meltan, so it is in none.
  expect(inRegion({ species: 'Meltan', dex: 808, form: null })).toBe('No region');
  expect(named(['species', 'region'], { species: 'Meltan', dex: 808, form: null })).toBe('Meltan');

  // A new form could be a regional one, and a species the game data lacks could be in one.
  expect(inRegion({ unknownForm: true })).toBe('Unknown region');
  expect(inRegion({ species: null, dex: null, number: 1026 })).toBe('Unknown region');

  // Beside a species it is a word of its own, whether or not the form is in the name.
  expect(named(['species', 'region'], { ...raichu, form: 'Alola' })).toBe('Raichu · Alola');
  expect(named(['species', 'form', 'region'], { ...raichu, form: 'Alola' })).toBe('Alolan Raichu · Alola');
});

test('each background is a card of its own, even where two share a kind or a name', () => {
  const marowak = row(2);
  const showing = (number: number, index: number): Row => ({
    ...marowak,
    index,
    backgroundName: DATA.backgroundNames[number] ?? null,
  });

  // Cards 76 and 110, `S18` and `SEASON18`, are both named `Season 18 Might and Mastery 2025`, and the game data names
  // the second apart.
  expect(
    groupsOf(
      [showing(7, 20), showing(7, 21), showing(8, 22), showing(76, 23), showing(110, 24)],
      ['background'],
      'recent',
    )
      .map(card)
      .toSorted(),
  ).toEqual([
    'Barcelona City Safari 2023 ×2',
    'Mexico City City Safari 2023 ×1',
    'Season 18 Might and Mastery 2025 (#110) ×1',
    'Season 18 Might and Mastery 2025 ×1',
  ]);
});

test('a background with the name of a costume says it is one, where a group in the costume is beside it', () => {
  const machamp: Row = { ...row(1), species: 'Machamp', dex: 68, form: null };
  const dressed: Row = { ...machamp, index: 20, costume: ['Wildarea 2026 01'] };
  const shown: Row = { ...machamp, index: 21, background: 'special', backgroundName: 'GO Wild Area 2026' };
  const both: Row = { ...dressed, index: 22, background: 'special', backgroundName: 'GO Wild Area 2026' };

  const names = (rows: readonly Row[], fields: readonly GroupField[]) => groupsOf(rows, fields, 'recent').map(card);

  expect(names([dressed, shown, both], ['species', 'costume', 'background'])).toEqual([
    'Machamp · GO Wild Area 2026 ×1',
    'Machamp · GO Wild Area 2026 background ×1',
    'Machamp · GO Wild Area 2026 · GO Wild Area 2026 ×1',
  ]);

  expect(names([dressed, shown], ['costume', 'background'])).toEqual([
    'GO Wild Area 2026 ×1',
    'GO Wild Area 2026 background ×1',
  ]);

  // Beside no such group its name is enough, and with the backgrounds left together no group is called after one.
  expect(names([machamp, shown], ['costume', 'background'])).toEqual([
    'No costume · No background ×1',
    'GO Wild Area 2026 ×1',
  ]);

  expect(names([dressed, shown], ['costume'])).toEqual(['GO Wild Area 2026 ×1', 'No costume ×1']);

  // The country, the one word after a background's, stays as it is.
  const inJapan = [dressed, shown].map((one): Row => ({ ...one, country: 'Japan' }));

  expect(names(inJapan, ['costume', 'background', 'country'])).toEqual([
    'GO Wild Area 2026 · Japan ×1',
    'GO Wild Area 2026 background · Japan ×1',
  ]);
});

test('what the export cannot settle is a group of its own rather than a guess', () => {
  // The game master has no name for this costume.
  expect(named(['costume'], { costume: null })).toBe('Unknown costume');
  expect(named(['gender'], { gender: null })).toBe('Unknown gender');
  expect(named(['species', 'form'], { species: null })).toBe('Unknown species');

  // A new form, which is most often a costume, is apart from the Pikachu in none.
  const formed: Row = { ...row(1), index: 100, unknownForm: true };

  expect(groupsOf([row(1), formed], ['species', 'costume'], 'recent').map(card)).toEqual([
    'Pikachu ×1',
    'Pikachu · Unknown costume ×1',
  ]);

  expect(groupsOf([row(1), formed], ['species', 'form'], 'recent').map(card)).toEqual([
    'Pikachu ×1',
    'Pikachu · Unknown form ×1',
  ]);

  expect(named(['form'], { unknownForm: true })).toBe('Unknown form');

  // The form a species with no ordinary one is filed under is only a stand-in, so it is not named.
  expect(named(['species', 'form'], { species: 'Sinistea', form: 'Phony', unknownForm: true })).toBe(
    'Sinistea · Unknown form',
  );

  // A costume given by its number is known whatever the form.
  expect(named(['costume'], { unknownForm: true, costume: ['Holiday 2016'] })).toBe('Holiday 2016');

  // A background card too new for the game data to say which kind it is.
  expect(named(['background'], { background: null, backgroundName: null })).toBe('Unknown background');

  // One whose kind it knows and whose name it does not reads as the kind.
  expect(named(['background'], { background: 'location', backgroundName: null })).toBe('Location background');

  // A size with no badge to read and no height band to read it off, apart from the average Pikachu beside it.
  expect(groupsOf([row(1), { ...row(1), index: 100, size: null }], ['size'], 'recent').map(card)).toEqual([
    'Average size ×1',
    'Unknown size ×1',
  ]);

  // A costume the export gave by a number newer than the game master is all the ones it might be, apart from each of
  // them, and the same choice whichever order the names come in.
  const choice = ['Holiday 2022', 'May 2023', 'November 2018', 'Spring 2023'];
  const sylveon: Row = { ...row(7), costume: choice };
  const settled: Row = { ...sylveon, index: 100, costume: ['Holiday 2022'] };
  const shuffled: Row = { ...sylveon, index: 101, costume: choice.toReversed() };

  expect(groupsOf([sylveon, settled, shuffled], ['costume'], 'recent').map(card)).toEqual([
    'Holiday 2022, May 2023, November 2018 or Spring 2023 ×2',
    'Holiday 2022 ×1',
  ]);

  // Too many to read out, and still apart from each of them and from one with no name to give.
  const many: Row = { ...sylveon, index: 102, costume: [...choice, 'Winter 2020'] };
  const nameless: Row = { ...sylveon, index: 103, costume: null };

  expect(groupsOf([settled, many, nameless], ['costume'], 'recent').map(card)).toEqual([
    'Holiday 2022 ×1',
    'Unknown costume ×1',
    'Unknown costume ×1',
  ]);
});

test('a costume is headed by its title, and two names with one title are one group', () => {
  const wearing = (index: number, species: string, costume: string): Row => ({
    ...row(1),
    index,
    species,
    costume: [costume],
  });
  const rows = [
    wearing(100, 'Pikachu', 'Halloween 2026'),
    wearing(101, 'Zubat', 'Halloween 2026 01'),
    wearing(102, 'Venusaur', 'Copy 2019'),
  ];

  expect(groupsOf(rows, ['costume'], 'count').map(card)).toEqual(['Halloween 2026 ×2', 'Clone ×1']);
  expect(named(['species', 'costume'], { species: 'Mewtwo', costume: ['A'] })).toBe('Mewtwo · Armored');
});

test('two costumes the game master calls one name on two species are a group each', () => {
  const wearing = (index: number, species: string): Row => ({ ...row(1), index, species, costume: ['Costume 2020'] });

  expect(groupsOf([wearing(100, 'Gengar'), wearing(101, 'Lapras')], ['costume'], 'name').map(card)).toEqual([
    'Halloween 2020 ×1',
    'Scarf ×1',
  ]);
});

test("Pikachu's two costumes the game master calls one name are a group each, drawn in its own", () => {
  const flowers: Row = { ...row(1), index: 100, costume: ['Gofest 2022'], costumeEvolves: false };
  const scarf: Row = { ...flowers, index: 101, costumeEvolves: null };
  const fields = ['species', 'costume'] as const;
  const spriteOf = sprites(DATA, {});

  expect(
    groupsOf([flowers, scarf, { ...scarf, index: 102 }], fields, 'count').map((group) => [
      card(group),
      spriteOf(sampleOf(group, fields)),
    ]),
  ).toEqual([
    ['Pikachu · GO Fest 2022 Scarf ×2', `${ICON_BASE}pm25.fGOFEST_2022.icon.png`],
    ['Pikachu · GO Fest 2022 Flowers ×1', `${ICON_BASE}pm25.cGOFEST_2022_NOEVOLVE.icon.png`],
  ]);
});

test('a group stands where its first Pokémon would, and keeps its Pokémon in that order', () => {
  expect(cards(['species'], 'number').slice(0, 4)).toEqual([
    'Venusaur ×1',
    'Charmander ×1',
    'Pikachu ×2',
    'Marowak ×1',
  ]);
  expect(cards(['species'], 'number').at(-1)).toBe('Unknown species ×1');

  const byCp = groupsOf(ROWS, ['costume'], 'cp');

  expect(byCp.map(card)).toEqual(['No costume ×9', 'November 2018 ×1', 'GO Fest 2026 Cap Red ×1', 'Halloween 2026 ×1']);
  expect(byCp[0]?.rows.map(({ cp }) => cp)).toEqual([3792, 3100, 2100, 1203, 764, 540, 421, 300, 100]);
});

test('under Name a group stands by what its card says, and no nickname moves it', () => {
  // The Deoxys is nicknamed Sparky, and the Marowak stays under M, as it does on its own.
  const inOrder = [
    'Charmander ×1',
    'Deoxys (Attack) ×1',
    'Dragonite ×1',
    'Flabébé (Blue) ×1',
    'Alolan Marowak ×1',
    'Pikachu ×2',
    'Sinistea (Antique) ×1',
    'Sylveon ×1',
    'Unknown species ×1',
    'Unown (R) ×1',
    'Venusaur ×1',
  ];

  expect(cards(['species', 'form'], 'name')).toEqual(inOrder);
  expect(cards(['species', 'form'], '-name')).toEqual(inOrder.toReversed());

  // Without the species it is the label, not the first species inside: Venusaur's family is Bulbasaur's.
  expect(cards(['family'], 'name').slice(0, 3)).toEqual([
    'Bulbasaur family ×1',
    'Charmander family ×1',
    'Cubone family ×1',
  ]);
  expect(cards(['shiny'], '-name')).toEqual(['Shiny ×1', 'Not shiny ×11']);

  // A mark goes by its word.
  expect(cards(['gender'], 'name')).toEqual(['♀ ×4', 'Genderless ×3', '♂ ×5']);
});

test('the nicknames in groups Name leaves level order the Pokémon in each and not the groups', () => {
  const raichu: Row = { ...row(1), index: 100, species: 'Raichu', dex: 26, number: 26, nickname: 'Zed', cp: 900 };
  const weak: Row = { ...raichu, index: 101, nickname: 'Mid', cp: 10, caught: raichu.caught - 1 };
  const alolan: Row = { ...raichu, index: 102, form: 'Alola', nickname: 'Aaa', cp: 500, caught: raichu.caught + 1 };
  const read = (sort: string) => groupsOf([alolan, weak, raichu], ['species', 'form'], sort);

  // The ordinary form first, as under Pokédex, either way round.
  expect(read('name').map(card)).toEqual(['Raichu ×2', 'Alolan Raichu ×1']);
  expect(read('-name').map(card)).toEqual(['Raichu ×2', 'Alolan Raichu ×1']);

  // The keys after it read each group's highest CP or newest catch, not those of the first by nickname.
  expect(read('name,cp').map(card)).toEqual(['Raichu ×2', 'Alolan Raichu ×1']);
  expect(read('name,recent').map(card)).toEqual(['Alolan Raichu ×1', 'Raichu ×2']);
  expect(read('name,-count').map(card)).toEqual(['Alolan Raichu ×1', 'Raichu ×2']);

  expect(read('name')[0]?.rows).toEqual([weak, raichu]);
  expect(read('-name')[0]?.rows).toEqual([raichu, weak]);
});

test('groups the order leaves level go no form, costume or background first, then newest first', () => {
  // The Pikachu in a cap is the newer catch, which Pokédex alone would put first.
  expect(cards(['species', 'costume'], 'number').slice(2, 4)).toEqual([
    'Pikachu ×1',
    'Pikachu · GO Fest 2026 Cap Red ×1',
  ]);
  expect(groupsOf([row(8), row(1)], ['costume'], 'count').map(card)).toEqual([
    'No costume ×1',
    'GO Fest 2026 Cap Red ×1',
  ]);

  // The form is weighed before the background, as the Group list reads them.
  const raichu: Row = { ...row(1), index: 100, species: 'Raichu', dex: 26, number: 26 };
  const alolan: Row = { ...raichu, index: 101, form: 'Alola', caught: raichu.caught + 1 };
  const shown: Row = { ...raichu, index: 102, background: 'location', backgroundName: 'Barcelona City Safari 2023' };
  const raichus = [raichu, alolan, { ...shown, caught: raichu.caught + 2 }];
  const fields: GroupField[] = ['species', 'form', 'background'];

  expect(groupsOf(raichus, fields, 'number').map(card)).toEqual([
    'Raichu ×1',
    'Raichu · Barcelona City Safari 2023 ×1',
    'Alolan Raichu ×1',
  ]);

  // Recent leaves no two level, so the newest catch's group still goes first.
  expect(groupsOf(raichus, fields, 'recent').map(card)).toEqual([
    'Raichu · Barcelona City Safari 2023 ×1',
    'Alolan Raichu ×1',
    'Raichu ×1',
  ]);
});

test('Country groups by where it was caught, with those that have no place in one of their own', () => {
  expect(cards(['country'], 'count')).toEqual([
    'Unknown country ×8',
    'Australia ×1',
    'Spain ×1',
    'United Kingdom ×1',
    'United States ×1',
  ]);

  // The country is on every card, there being no ordinary one, and orders those the sort leaves level.
  const pikachu = ['Spain', 'Japan', null].map((country, at): Row => ({ ...row(1), index: 20 + at, country }));

  expect(groupsOf(pikachu, ['species', 'country'], 'number').map(card)).toEqual([
    'Pikachu · Japan ×1',
    'Pikachu · Spain ×1',
    'Pikachu · Unknown country ×1',
  ]);
});

test("a species' forms, costumes and backgrounds go from A to Z where the order leaves them level", () => {
  // Caught in the order given, so newest first would run the other way.
  const held = (...looks: readonly Partial<Row>[]) =>
    looks.map((look, at): Row => ({ ...row(3), form: null, index: 100 + at, caught: 100 + at, ...look }));
  const read = (rows: readonly Row[], sort: string, ...fields: GroupField[]) =>
    groupsOf(rows, ['species', ...fields], sort).map(card);

  const letters = held({ form: 'B' }, { form: 'Question Mark' }, { form: 'C' }, { form: 'A' });
  const inOrder = ['Unown (?) ×1', 'Unown (A) ×1', 'Unown (B) ×1', 'Unown (C) ×1'];

  expect(read(letters, 'name', 'form')).toEqual(inOrder);
  expect(read(letters, '-name', 'form')).toEqual(inOrder);
  expect(read(letters, 'number', 'form')).toEqual(inOrder);

  // One in a costume and on a background goes after the costume alone and ahead of the next one.
  const shown = { background: 'location', backgroundName: 'Barcelona City Safari 2023' } as const;
  const pikachu = { species: 'Pikachu', dex: 25 };
  const dressed = held(
    { ...pikachu, costume: ['November 2018'] },
    { ...pikachu, costume: ['Holiday 2016'], ...shown },
    { ...pikachu, ...shown },
    { ...pikachu, costume: ['Holiday 2016'] },
    pikachu,
  );

  expect(read(dressed, 'number', 'costume', 'background')).toEqual([
    'Pikachu ×1',
    'Pikachu · Barcelona City Safari 2023 ×1',
    'Pikachu · Holiday 2016 ×1',
    'Pikachu · Holiday 2016 · Barcelona City Safari 2023 ×1',
    'Pikachu · November 2018 ×1',
  ]);

  // The looks of a species come first, and then the regions and the stars, the fewest first.
  const flawless = { iv: { attack: 15, defense: 15, stamina: 15 } };
  const rated = held(
    { ...pikachu, ...flawless },
    { ...pikachu, ...shown, ...flawless },
    { ...pikachu, iv: { attack: 0, defense: 0, stamina: 0 } },
    { ...pikachu, ...shown, iv: { attack: 0, defense: 0, stamina: 0 } },
  );

  expect(read(rated, 'number', 'stars', 'background')).toEqual([
    'Pikachu · 0 ★ ×1',
    'Pikachu · 4 ★ ×1',
    'Pikachu · 0 ★ · Barcelona City Safari 2023 ×1',
    'Pikachu · 4 ★ · Barcelona City Safari 2023 ×1',
  ]);

  const raichu = { species: 'Raichu', dex: 26 };

  expect(read(held({ ...raichu, form: 'Alola' }, raichu), 'number', 'region')).toEqual([
    'Raichu · Alola ×1',
    'Raichu · Kanto ×1',
  ]);

  // A shiny stays beside the ordinary one of its look, the newer catch of the two first.
  const colours = held({ form: 'B' }, { form: 'B', shiny: true }, { form: 'A', shiny: true }, { form: 'A' });

  expect(read(colours, 'number', 'form', 'shiny')).toEqual([
    'Unown (A) ×1',
    'Unown (A) · Shiny ×1',
    'Unown (B) · Shiny ×1',
    'Unown (B) ×1',
  ]);
});

test('Count puts the biggest group first, ties and the Pokémon inside each going newest first', () => {
  expect(cards(['species'], 'count')).toEqual([
    'Pikachu ×2',
    'Sinistea ×1',
    'Dragonite ×1',
    'Flabébé ×1',
    'Deoxys ×1',
    'Sylveon ×1',
    'Marowak ×1',
    'Charmander ×1',
    'Unown ×1',
    'Venusaur ×1',
    'Unknown species ×1',
  ]);

  expect(cards(['costume'], 'count')[0]).toBe('No costume ×9');
  expect(groupsOf(ROWS, ['species'], 'count')[0]?.rows.map(({ index }) => index)).toEqual([8, 1]);
});

test('Count orders the groups in its place among the keys, either way round', () => {
  // Shiny first, then the biggest group, then the newest catch's.
  expect(cards(['species'], 'shiny,count').slice(0, 3)).toEqual(['Marowak ×1', 'Pikachu ×2', 'Sinistea ×1']);
  expect(cards(['shiny'], '-count')).toEqual(['Shiny ×1', 'Not shiny ×11']);

  // Pokédex then Count puts the most common variant of a species first.
  const capped: Row = { ...row(8), index: 100 };
  const pikachu = [row(1), row(8), capped, row(5)];

  expect(groupsOf(pikachu, ['species', 'costume'], 'number,count').map(card)).toEqual([
    'Charmander ×1',
    'Pikachu · GO Fest 2026 Cap Red ×2',
    'Pikachu ×1',
  ]);
  expect(groupsOf(pikachu, ['species', 'costume'], 'number,-count').map(card)).toEqual([
    'Charmander ×1',
    'Pikachu ×1',
    'Pikachu · GO Fest 2026 Cap Red ×2',
  ]);
});

test("a group's card is drawn as what its Pokémon have in common", () => {
  // Minior's row of the table `build:sprites` writes, as `icons.test.mts` pins it.
  const spriteOf = sprites(DATA, { 774: 'pm774.fMETEOR.icon.png' });

  const drawn = (index: number, fields: readonly GroupField[], over: Partial<Row> = {}) => {
    const [group] = groupsOf([{ ...row(index), ...over }], fields, 'recent');

    if (!group) {
      throw new Error(`row ${index} made no group`);
    }

    return sampleOf(group, fields);
  };

  // A shiny Alolan Marowak grouped by its species alone is drawn as a plain Marowak, and as itself once its form and
  // colouring are picked too.
  expect(spriteOf(drawn(2, ['species']))).toBe(`${ICON_BASE}pm105.icon.png`);
  expect(spriteOf(drawn(2, ['species', 'form', 'shiny']))).toBe(`${ICON_BASE}pm105.fALOLA.s.icon.png`);

  // A costume is drawn only where the costume is picked.
  expect(spriteOf(drawn(8, ['species']))).toBe(`${ICON_BASE}pm25.icon.png`);
  expect(spriteOf(drawn(8, ['species', 'costume']))).toBe(`${ICON_BASE}pm25.fGOFEST_2026_CAP_RED.icon.png`);

  // A female who looks different is drawn as one only where the gender is picked.
  const unfezant = { dex: 521, species: 'Unfezant', gender: 'female' } as const;

  expect(spriteOf(drawn(1, ['species'], unfezant))).toBe(`${ICON_BASE}pm521.icon.png`);
  expect(spriteOf(drawn(1, ['species', 'gender'], unfezant))).toBe(`${ICON_BASE}pm521.g2.icon.png`);

  // So is one whose female is a form of her own.
  const frillish = { dex: 592, species: 'Frillish', form: 'Female', gender: 'female' } as const;

  expect(spriteOf(drawn(1, ['species'], frillish))).toBe(`${ICON_BASE}pm592.icon.png`);
  expect(spriteOf(drawn(1, ['species', 'gender'], frillish))).toBe(`${ICON_BASE}pm592.fFEMALE.icon.png`);

  // One grouped by region is drawn in its regional form, and in no other.
  expect(spriteOf(drawn(2, ['species', 'region']))).toBe(`${ICON_BASE}pm105.fALOLA.icon.png`);
  expect(drawn(1, ['species', 'region'], frillish)).toMatchObject({ form: null });

  // One whose export leaves the gender out is grouped with others of any form.
  expect(drawn(1, ['species', 'gender'], { ...frillish, gender: null })).toMatchObject({ form: null });

  // Minior has no ordinary form to fall back on, so a group not split by form is drawn as the Pokédex draws it.
  const minior = { dex: 774, species: 'Minior', form: 'Meteor Blue' };

  expect(spriteOf(drawn(1, ['size'], minior))).toBe(`${ICON_BASE}pm774.fMETEOR.icon.png`);
  expect(spriteOf(drawn(1, ['size', 'form'], minior))).toBe(`${ICON_BASE}pm774.fMETEOR_BLUE.icon.png`);

  // The marks and the lucky shimmer follow the same rule.
  expect(drawn(4, ['species'])).toMatchObject({ lucky: false });
  expect(drawn(4, ['species', 'lucky'])).toMatchObject({ lucky: true });
  expect(drawn(5, ['species'])).toMatchObject({ shadow: false });
  expect(drawn(5, ['alignment'])).toMatchObject({ shadow: true, species: 'Charmander' });
  expect(drawn(1, ['species'], { max: 'gigantamax' })).toMatchObject({ max: null });
  expect(drawn(1, ['max'], { max: 'gigantamax' })).toMatchObject({ max: 'gigantamax', species: 'Pikachu' });
  expect(drawn(2, ['species'])).toMatchObject({ background: 'none' });
  expect(drawn(2, ['background'])).toMatchObject({ background: 'location', species: 'Marowak' });

  // Its picture and effect go with it: drawn behind a group of one background, and behind no group that leaves
  // backgrounds apart.
  const mega = { backgroundImage: 'sb_GoTour2026_mega', backgroundEffect: 'bgfx_Mega' };

  expect(drawn(2, ['background'])).toMatchObject({ backgroundImage: 'lc_CitySafari2023_barcelona_2023' });
  expect(drawn(2, ['background'], mega)).toMatchObject(mega);
  expect(drawn(2, ['species'], mega)).toMatchObject({ backgroundImage: null, backgroundEffect: null });
});

test('groups are drawn shiny only where every Pokémon the search finds is shiny', () => {
  const found = [row(1), row(2), { ...row(1), index: 20, shiny: true }, { ...row(5), index: 21, shiny: true }];

  const shiny = (rows: readonly Row[], fields: readonly GroupField[]) =>
    groupsOf(rows, fields, 'number').map((group) => sampleOf(group, drawnBy(rows, fields)).shiny);

  // One of the two Pikachu found is not shiny, so the Charmander and Marowak are drawn in their ordinary colours too.
  expect(shiny(found, ['species'])).toEqual([false, false, false]);

  expect(shiny(found, ['species', 'shiny'])).toEqual([true, false, true, true]);
  expect(shiny(found.slice(1), ['species'])).toEqual([true, true, true]);
});

test('groups are drawn lucky, shadow or the like only where every Pokémon the search finds is', () => {
  const plain = { lucky: false, shadow: false, purified: false, max: null, background: 'none' } as const;
  const barcelona = { backgroundName: 'Barcelona', backgroundImage: 'lc_CitySafari2023_barcelona_2023' };

  const drawn = (one: Partial<Row>, two: Partial<Row>) => {
    const found = [
      { ...row(1), ...plain, ...one },
      { ...row(5), ...plain, ...two },
    ];

    return groupsOf(found, ['species'], 'number').map((group) => sampleOf(group, drawnBy(found, ['species'])));
  };

  const marks: Partial<Row>[] = [
    { lucky: true },
    { shadow: true },
    { purified: true },
    { max: 'dynamax' },
    { max: 'gigantamax' },
    { background: 'location', ...barcelona },
  ];

  for (const mark of marks) {
    expect(drawn(mark, mark)).toEqual([expect.objectContaining(mark), expect.objectContaining(mark)]);
    expect(drawn(mark, {})).toEqual([expect.objectContaining(plain), expect.objectContaining(plain)]);
  }

  // Both have a background, both a badge or both a Max form, but not the same one.
  expect(drawn({ background: 'location', ...barcelona }, { background: 'location', backgroundName: 'Seoul' })).toEqual([
    expect.objectContaining(plain),
    expect.objectContaining(plain),
  ]);
  expect(drawn({ shadow: true, max: 'dynamax' }, { purified: true, max: 'gigantamax' })).toEqual([
    expect.objectContaining(plain),
    expect.objectContaining(plain),
  ]);
});

test("a costume drawn on a form is drawn on its group's card, which does not name the form", () => {
  const costumeIcons = ['Average', 'Super'].map((form) => ({
    dex: 710,
    name: 'Fall 2022',
    form,
    icon: `pm710.f${form.toUpperCase()}.cFALL_2022.icon.png`,
    shiny: null,
    evolves: true,
  }));

  const spriteOf = sprites({ ...DATA, costumeIcons }, {});
  const pumpkaboo = { ...row(1), dex: 710, species: 'Pumpkaboo', costume: ['Fall 2022'] };
  const sizes = ['Average', 'Super'].map((form, at): Row => ({ ...pumpkaboo, index: 100 + at, form, cp: 100 + at }));
  const fields = ['species', 'costume'] as const;

  const drawn = (sort: string, over: Partial<Row> = {}) =>
    groupsOf(
      sizes.map((size) => ({ ...size, ...over })),
      fields,
      sort,
    ).map((group) => [card(group), spriteOf(sampleOf(group, fields))]);

  // Several sizes in one group are drawn as its first, which the sort picks.
  expect(drawn('cp')).toEqual([['Pumpkaboo · Fall 2022 ×2', `${ICON_BASE}pm710.fSUPER.cFALL_2022.icon.png`]]);
  expect(drawn('-cp')).toEqual([['Pumpkaboo · Fall 2022 ×2', `${ICON_BASE}pm710.fAVERAGE.cFALL_2022.icon.png`]]);

  // With no costume, or one the export cannot settle, the form is still left out.
  for (const costume of [[], null, ['Fall 2022', 'Fall 2023']]) {
    expect(drawn('cp', { costume }).map(([, sprite]) => sprite)).toEqual([`${ICON_BASE}pm710.icon.png`]);
  }
});

test('a group is led by the Pokémon that puts it in its place, which its nickname has no part in', () => {
  const [strong, weak] = [
    { ...row(1), index: 100, cp: 900, nickname: 'Zed' },
    { ...row(1), index: 101, cp: 50, nickname: 'Abe' },
  ];

  const led = (sort: string) => {
    const [group] = groupsOf([weak, strong], ['species'], sort);

    return [group?.leader.cp, group?.rows[0].cp];
  };

  expect(led('cp')).toEqual([900, 900]);
  expect(led('-cp')).toEqual([50, 50]);

  // Inside, Name puts Abe first, but which of two groups called the same comes first goes by the highest CP.
  expect(led('name,cp')).toEqual([900, 50]);
});

test('a group of many species that are no family draws none of them', () => {
  const drawn = (fields: readonly GroupField[]) =>
    groupsOf(ROWS, fields, 'recent').map((group) => hasPicture(group, fields));

  // Split by species, every group is one; by costume alone, the costumeless group holds several.
  expect(drawn(['species']).every(Boolean)).toBe(true);
  expect(groupsOf(ROWS, ['costume'], 'recent').find(({ key }) => key === '')).toSatisfy(
    (group: ResultsGroup) => !hasPicture(group, ['costume']),
  );

  // Two Pikachu share a species whatever else they are.
  expect(hasPicture({ key: '', rows: [row(1), row(8)], label: [], leader: row(1) }, ['costume'])).toBe(true);
});

/**
 * Costume titles, each rule on names `data/game-master.json` held on 2026-12-24.
 */

import { expect, test } from 'vitest';

import { DATA } from '../testing/game-master.mts';
import { costumeSpellings, costumeTitle, titleSpellings, wornSpellings, wornTitles } from './costumes.js';

test.each([
  // A name that says nothing of the costume.
  ['Copy 2019', 'Clone'],
  ['A', 'Armored'],

  // Words run together or cut to initials.
  ['Gofest 2026 Cap Red', 'GO Fest 2026 Cap Red'],
  ['Gotour 2023 Bandana', 'GO Tour 2023 Bandana'],
  ['Wildarea 2024', 'GO Wild Area 2024'],
  ['Wcs 2026', 'World Championships 2026'],
  ['Tcg 2022', 'TCG 2022'],
  ['Flying 5th Anniv', 'Flying 5th Anniversary'],
  ['Jan 2020', 'January 2020'],
  ['Feb 2019', 'February 2019'],

  // A last `01` beside a year goes, and one that tells two costumes apart stays.
  ['Winter 2026 01', 'Winter 2026'],
  ['Anniversary 2026 Malaysia 01', 'Anniversary 2026 Malaysia'],
  ['Tshirt 01', 'T-shirt 01'],
  ['Flying 01', 'Flying 01'],

  // Nobody has settled what these are, and the rest read well already.
  ['Bb 2026', 'Bb 2026'],
  ['Costume 2020', 'Costume 2020'],
  ['Holiday 2016', 'Holiday 2016'],
])('%s is shown as %s, and found by both', (name, title) => {
  expect(costumeTitle(name, null)).toBe(title);
  expect(new Set(costumeSpellings(name, null))).toEqual(new Set([title, name]));
});

test.each([
  ['Wildarea 2026 01', 'GO Wild Area 2026', 'Wildarea 2026'],
  ['Anniversary 2026 Philippine 01', 'Anniversary 2026 Philippines', 'Anniversary 2026 Philippine'],

  // The form of Sinistea, Polteageist or Wooper that is wearing it.
  ['A Halloween 2026 01', 'Halloween 2026', 'A Halloween 2026'],
  ['P Halloween 2026 01', 'Halloween 2026', 'P Halloween 2026'],
  ['Paldea Winter 2026 01', 'Winter 2026', 'Paldea Winter 2026'],
])('%s is shown as %s, and found by %s as well', (name, title, without) => {
  expect(costumeTitle(name, null)).toBe(title);
  expect(costumeSpellings(name, null)).toEqual([title, without, name]);
});

test('no costume has a title with a month cut short', () => {
  const names = [
    ...DATA.forms.flatMap(({ costume, form }) => (costume && form !== null ? [form] : [])),
    ...DATA.costumeIcons.map(({ name }) => name),
  ];

  const titles = names.map((name) => costumeTitle(name, null));

  expect(titles).toEqual(expect.arrayContaining(['January 2020', 'February 2019', 'April 2020']));
  expect(titles.filter((title) => /\b(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b/.test(title))).toEqual([]);
});

test.each([
  ['Gofest 2024 Sscarf', 'Day Scarf', 'GO Fest 2024 Sscarf'],
  ['Gofest 2024 Mscarf', 'Night Scarf', 'GO Fest 2024 Mscarf'],
  ['Gotour 2026 C 02', 'Serena’s Hat', 'GO Tour 2026 C 02'],
  ['Costume 1', 'World Cap', 'Costume 1'],
  ['2020', '2020 Glasses', '2020'],
  ['K 2026 A 01', 'Hanbok', 'K 2026 A 01'],
])('%s, a code, is shown as %s, and found by %s as well', (name, title, inWords) => {
  expect(costumeTitle(name, null)).toBe(title);
  expect(costumeSpellings(name, null)).toEqual([...new Set([title, inWords, name])]);
});

test.each([
  ['Costume 2020', 'Gengar', 'Halloween 2020'],
  ['Costume 2020', 'Lapras', 'Scarf'],
  ['Costume 2020', 'Pikachu', '4th Anniversary Balloons'],
  ['Costume 2020', 'Sableye', 'Litwick Hat'],
  ['Pi', 'Pikachu', 'Detective Hat'],
  ['Pi', 'Raichu', 'Detective Hat'],
  ['Pi', 'Slowpoke', 'Hat'],
])(
  '%s is on %s shown as %s, which no other costume of it is, and found and offered by both',
  (name, species, title) => {
    expect(costumeTitle(name, species)).toBe(title);
    expect(costumeSpellings(name, species)).toEqual([title, name]);
    expect(titleSpellings(title)).toEqual([title, name]);

    // Those the game has as a form of the species, and those only its artwork names.
    const dex = DATA.forms.find((form) => form.species === species)?.dex;
    const names = [
      ...DATA.forms.flatMap(({ dex: of, form, costume }) => (of === dex && costume && form !== null ? [form] : [])),
      ...DATA.costumeIcons.flatMap(({ dex: of, name: worn }) => (of === dex ? [worn] : [])),
    ];

    expect(new Set(names.filter((one) => costumeTitle(one, species) === title))).toEqual(new Set([name]));
  },
);

test('a name several species share is left as it is on any other, and where the species is not known', () => {
  for (const name of ['Costume 2020', 'Pi']) {
    expect([costumeTitle(name, 'Snorlax'), costumeTitle(name, null)]).toEqual([name, name]);
  }
});

test("Pikachu's two costumes called `Gofest 2022` are told apart by what is worn, and found by the name they share", () => {
  // The flowers are given by a number, which says whether they evolve, and the scarf is a form, which does not.
  const flowers = { species: 'Pikachu', costume: ['Gofest 2022'], costumeEvolves: false, unknownForm: false };
  const scarf = { ...flowers, costumeEvolves: null };

  expect(wornTitles(flowers)).toEqual(['GO Fest 2022 Flowers']);
  expect(wornTitles(scarf)).toEqual(['GO Fest 2022 Scarf']);
  expect(wornSpellings(flowers)).toEqual([['GO Fest 2022 Flowers', 'GO Fest 2022', 'Gofest 2022']]);
  expect(titleSpellings('GO Fest 2022 Scarf')).toEqual(['GO Fest 2022 Scarf', 'GO Fest 2022']);

  // Snorlax wears another by that name, and a Pikachu the export does not settle on one for may be wearing either.
  expect(wornTitles({ ...flowers, species: 'Snorlax' })).toEqual(['GO Fest 2022']);
  expect(wornTitles({ ...scarf, costume: ['Gofest 2022', 'Fall 2022'] })).toEqual(['GO Fest 2022', 'Fall 2022']);

  expect(wornTitles({ ...scarf, costume: [] })).toEqual([]);
  expect([wornTitles({ ...scarf, costume: null }), wornSpellings({ ...scarf, costume: null })]).toEqual([[], null]);
});

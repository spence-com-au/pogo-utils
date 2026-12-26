/**
 * Costume titles, each rule on names `data/game-master.json` held on 2026-12-24.
 */

import { expect, test } from 'vitest';

import { costumeSpellings, costumeTitle, wornSpellings, wornTitles } from './costumes.js';

test.each([
  // A name that says nothing of the costume.
  ['Copy 2019', 'Clone'],
  ['A', 'Armored'],

  // Words run together or cut to initials.
  ['Gofest 2024 Sscarf', 'GO Fest 2024 Sscarf'],
  ['Gotour 2026 C 02', 'GO Tour 2026 C 02'],
  ['Wildarea 2024', 'GO Wild Area 2024'],
  ['Wcs 2026', 'World Championships 2026'],
  ['Tcg 2022', 'TCG 2022'],

  // A last `01` beside a year goes, and one that tells two costumes apart stays.
  ['Winter 2026 01', 'Winter 2026'],
  ['Wildarea 2026 01', 'GO Wild Area 2026'],
  ['Anniversary 2026 Malaysia 01', 'Anniversary 2026 Malaysia'],
  ['Tshirt 01', 'T-shirt 01'],
  ['Flying 01', 'Flying 01'],

  // The letter of Sinistea's or Polteageist's form.
  ['A Halloween 2026 01', 'Halloween 2026'],
  ['P Halloween 2026 01', 'Halloween 2026'],

  // Nobody has settled what these are, and the rest read well already.
  ['Bb 2026', 'Bb 2026'],
  ['K 2026 A 01', 'K 2026 A 01'],
  ['Pxp 2026', 'Pxp 2026'],
  ['Holiday 2016', 'Holiday 2016'],
])('%s is shown as %s, and found by both', (name, title) => {
  expect(costumeTitle(name)).toBe(title);
  expect(costumeSpellings(name)).toEqual([title, name]);
});

test("Pikachu's two costumes called `Gofest 2022` are told apart by what is worn, and found by the name they share", () => {
  // The flowers are given by a number, which says whether they evolve, and the scarf is a form, which does not.
  const flowers = { species: 'Pikachu', costume: ['Gofest 2022'], costumeEvolves: false, unknownForm: false };
  const scarf = { ...flowers, costumeEvolves: null };

  expect(wornTitles(flowers)).toEqual(['GO Fest 2022 Flowers']);
  expect(wornTitles(scarf)).toEqual(['GO Fest 2022 Scarf']);
  expect(wornSpellings(flowers)).toEqual([['GO Fest 2022 Flowers', 'GO Fest 2022', 'Gofest 2022']]);

  // Snorlax wears another by that name, and a Pikachu the export does not settle on one for may be wearing either.
  expect(wornTitles({ ...flowers, species: 'Snorlax' })).toEqual(['GO Fest 2022']);
  expect(wornTitles({ ...scarf, costume: ['Gofest 2022', 'Fall 2022'] })).toEqual(['GO Fest 2022', 'Fall 2022']);

  expect(wornTitles({ ...scarf, costume: [] })).toEqual([]);
  expect([wornTitles({ ...scarf, costume: null }), wornSpellings({ ...scarf, costume: null })]).toEqual([[], null]);
});

/**
 * Costume titles, each rule on names `data/game-master.json` held on 2026-12-24.
 */

import { expect, test } from 'vitest';

import { costumeSpellings, costumeTitle } from './costumes.js';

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

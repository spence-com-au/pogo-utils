import { expect, test } from 'vitest';

import { formShown } from './variants.js';

test('formShown is what the forms table has in brackets, and null where it has nothing or could mean several', () => {
  expect(formShown(412, 'Plant')).toBe('Plant Cloak');
  expect(formShown(718, 'Ten Percent')).toBe('10% Forme');
  expect(formShown(128, 'Paldea Aqua')).toBe('Aqua Breed');

  // An ordinary form where the species is its forms, and one where it has none.
  expect([formShown(386, null), formShown(25, null)]).toEqual(['Normal', null]);

  // A regional variant has nothing in brackets, and an ordinary Hippopotas could be the male or the female.
  expect([formShown(105, 'Alola'), formShown(449, null), formShown(99_999, null)]).toEqual([null, null, null]);
});

import { expect, test } from 'vitest';

import { familiesOf } from '../core/game-master.mts';
import { siteGameMaster } from '../testing/game-master.mts';
import FAMILIES from './evolutions.json' with { type: 'json' };

/**
 * The site's game master rather than the tests' copy in `testing/game-master.mts`: the families are vended from it, so
 * they are held to the file they came from, which a re-vend writes together with them.
 */
const DATA = siteGameMaster();

test('the families are the vended game master’s', () => {
  // Written by the same script, so apart they are a hand edit or half a re-vend, and `pnpm vend:game-master` mends it.
  expect(FAMILIES).toEqual(familiesOf(DATA.forms));
});

test('a species is in one family at most', () => {
  const species = FAMILIES.flat();

  expect(new Set(species).size).toBe(species.length);

  // Charmander's line, and Eevee's nine, which the dex does not keep together.
  expect(FAMILIES).toContainEqual([4, 5, 6]);
  expect(FAMILIES).toContainEqual([133, 134, 135, 136, 196, 197, 470, 471, 700]);
});

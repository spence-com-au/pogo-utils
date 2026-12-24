import { expect, test } from 'vitest';

import { familiesOf, linesOf } from '../core/game-master.mts';
import { siteGameMaster } from '../testing/game-master.mts';
import FAMILIES from './evolutions.json' with { type: 'json' };
import LINES from './lines.json' with { type: 'json' };

/**
 * The site's game master rather than the tests' copy in `testing/game-master.mts`: the families are vended from it, so
 * they are held to the file they came from, which a re-vend writes together with them.
 */
const DATA = siteGameMaster();

test('the families and the lines they split into are the vended game master’s', () => {
  // Written by the same script, so apart they are a hand edit or half a re-vend, and `pnpm vend:game-master` mends it.
  expect(FAMILIES).toEqual(familiesOf(DATA.forms));
  expect(LINES).toEqual(linesOf(DATA.forms));
});

test('a family splits only where a regional form evolves into a species another form does not', () => {
  const linesWith = (species: string) => LINES.find((lines) => lines.flat().some(([one]) => one === species));

  expect(linesWith('Mr. Rime')).toEqual([
    [
      ['Mr. Mime', 'galar'],
      ['Mr. Rime', null],
    ],
    [
      ['Mr. Mime', null],
      ['Mime Jr.', null],
    ],
  ]);

  // Galarian Zigzagoon becomes Galarian Linoone, though its branch names Linoone alone.
  expect(linesWith('Obstagoon')).toContainEqual(
    expect.arrayContaining([
      ['Zigzagoon', 'galar'],
      ['Linoone', 'galar'],
      ['Obstagoon', null],
    ]),
  );

  // Both Vulpix become Ninetales, the game master names no way to an Alolan Raichu or a Hisuian Typhlosion, and none at
  // all into Kleavor or Shedinja.
  for (const species of ['Vulpix', 'Raichu', 'Typhlosion', 'Kleavor', 'Shedinja']) {
    expect({ species, lines: linesWith(species) }).toEqual({ species, lines: undefined });
  }
});

test('a species is in one family at most', () => {
  const species = FAMILIES.flat();

  expect(new Set(species).size).toBe(species.length);

  // Charmander's line, and Eevee's nine, which the dex does not keep together.
  expect(FAMILIES).toContainEqual([4, 5, 6]);
  expect(FAMILIES).toContainEqual([133, 134, 135, 136, 196, 197, 470, 471, 700]);
});

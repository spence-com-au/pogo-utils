/**
 * The most clauses a stand-in is let spread to, held to none so that the give-up shows on the made-up export rather
 * than on a thousand Pokémon.
 */

import { JUDGE as judge, ROWS } from '../testing/export.js';
import { treeOf } from '../testing/search.js';
import { resultsOf } from './results.js';
import { standIn } from './stand-in.js';
import { leafText } from './tree.js';
import { expect, test, vi } from 'vitest';

vi.mock('./clauses.js', async (importActual) => ({
  ...(await importActual<typeof import('./clauses.js')>()),
  CLAUSES: 0,
}));

/** The Pokémon a typed search finds, failing loudly where it leaves any unsure. */
function found(query: string) {
  const results = resultsOf(treeOf(query), ROWS, judge);

  if (!('matches' in results)) {
    throw new Error(`\`${query}\` leaves ${results.unchecked.map(leafText).join(', ')} unsure`);
  }

  return results.matches;
}

test('a clause built for a Pokémon left over is given up on once a search is past the most it may spread to', () => {
  // Unlimited this is `costume&25,854`, its second clause built for the Pokémon `costume` leaves. With none to spare it
  // gives that up and settles for clauses that are each true of every Pokémon wanted.
  expect(standIn(ROWS, found('costume(gofest),costume(halloween)'), judge)?.query).toBe('25-854&costume&2hp');

  // What is found in clauses of that kind alone is no different.
  expect(standIn(ROWS, found('costume(gofest)'), judge)?.query).toBe('25&costume');
});

/** What the game says of a hit on ours, as text over our HP bar, read off committed frames of all three phones. */

import { expect, test } from 'vitest';
import { readEffect } from './effect.mts';
import { fixture } from './node/test-fixture.mts';

test.each([
  ['battle-latias', 1],

  // The bar moved in from where it rests, and the text with it.
  ['battle-overcast', 1],
  ['charged-avalanche', 1],

  // Fading out.
  ['charged-pixel8-mega-psystrike', 1],

  ['battle-crunch-entei', -1],
  ['battle-pixel8-moltres-body', -1],
  ['charged-deep-sky', -1],

  // The same over the opponent's bar too, and `SUPER EFFECTIVE!` there.
  ['battle-pixel8-moltres-wing', -1],
  ['battle-pixel8-xerneas-super-effective', -1],

  // The line naming a Pokémon sent in over its end.
  ['charged-pixel8-xerneas-foliage-high', -1],

  // Nothing said, of Pokémon as light as the text among them.
  ['battle-charizard-magmar', 0],
  ['battle-countdown', 0],
  ['battle-pixel8', 0],
  ['battle-pixel8-greninja', 0],
  ['battle-pixel11', 0],
  ['battle-pixel11-zacian', 0],
  ['battle-pixel11-melmetal', 0],
  ['charged-two-right', 0],

  // `BLOCKED!`, which is neither text nor nothing.
  ['charged-pixel8-xerneas-not-very-effective', undefined],
  ['charged-two-both', undefined],

  // Our bar not found, so nowhere to look.
  ['battle-night', undefined],
  ['battle-sliver-trail', undefined],
] as const)('the text over our bar in %s says %s', (name, effect) => {
  expect(readEffect(fixture(name))).toBe(effect);
});

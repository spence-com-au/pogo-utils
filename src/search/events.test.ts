/**
 * Event titles, over made-up event keys in each shape that `events.ts` has a rule for.
 */

import { expect, test } from 'vitest';

import { fold } from '../pokemon/names.js';
import { eventTitle } from './events.js';

/** Event keys made up to use every rule between them, and the title each is offered as. */
const TITLES: Readonly<Record<string, string>> = {
  badge_gowa_2031_atlantis_title: 'GOWA 2031 Atlantis',
  community_day_Jan2031_event_name: 'Community Day Jan 2031',
  community_day_bigPokemon_event_name: 'Community Day Big Pokémon',
  community_day_ditto_event_name: 'Community Day Ditto',
  event_title_ppk_2031: 'PPK 2031',
  gofest2031_day9: 'GO Fest 2031 Day 9',
  gofest2031_tag: 'GO Fest 2031',
  gotour__atlantis: 'GO Tour Atlantis',
  id_potw_2031_title: 'ID POTW 2031',
  in_fol_2031_event_title: 'IN FOL 2031',
  pokemon_run_2031_atlantis_title: 'Pokémon Run 2031 Atlantis',
  quest_title_Jan31cd: 'Jan 31 CD',
  ticket_somedaycd: 'Someday CD',
  tv_title_go_tour_2031_atlantis: 'GO Tour 2031 Atlantis',
};

test.each(Object.entries(TITLES))('`%s` is offered as `%s`', (key, title) => {
  expect(eventTitle(key)).toBe(title);
});

test.each(Object.keys(TITLES))('`%s` is found by its own title', (key) => {
  // `event(…)` looks for the folded text inside the folded key, so a title that spells out what its key does not would
  // be offered and then find nothing.
  expect(fold(key)).toContain(fold(eventTitle(key)));
});

test('a key the game wrapped and nothing else is offered as it is', () => {
  expect(eventTitle('_tag')).toBe('_tag');
});

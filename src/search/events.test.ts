/**
 * Event titles, over every event key one real export carries.
 */

import { expect, test } from 'vitest';

import { fold } from '../pokemon/names.js';
import { eventTitle } from './events.js';

/** Each event key of a real export of 13,000-odd Pokémon, and the title it is offered as. */
const TITLES: Readonly<Record<string, string>> = {
  badge_gowa_2025_global_title: 'GOWA 2025 Global',
  badge_gowa_2026_global_title: 'GOWA 2026 Global',
  community_day_Dec2021_event_name: 'Community Day Dec 2021',
  community_day_aloDude_event_name: 'Community Day Alo Dude',
  community_day_bulbasaur_event_name: 'Community Day Bulbasaur',
  community_day_classic_gible_event_name: 'Community Day Classic Gible',
  community_day_duskull_event_name: 'Community Day Duskull',
  community_day_eevee_event_name: 'Community Day Eevee',
  community_day_fletchling_event_name: 'Community Day Fletchling',
  community_day_gible_event_name: 'Community Day Gible',
  community_day_hoppip_event_name: 'Community Day Hoppip',
  community_day_machop_event_name: 'Community Day Machop',
  community_day_magmar_event_name: 'Community Day Magmar',
  community_day_nickit_event_name: 'Community Day Nickit',
  community_day_oshawott_event_name: 'Community Day Oshawott',
  community_day_pawniard_event_name: 'Community Day Pawniard',
  community_day_roselia_event_name: 'Community Day Roselia',
  community_day_sandshrew_event_name: 'Community Day Sandshrew',
  community_day_shinx_event_name: 'Community Day Shinx',
  community_day_snivy_event_name: 'Community Day Snivy',
  community_day_spheal_event_name: 'Community Day Spheal',
  community_day_stufful_event_name: 'Community Day Stufful',
  community_day_swablu_event_name: 'Community Day Swablu',
  community_day_tepig_event_name: 'Community Day Tepig',
  community_day_zorua_event_name: 'Community Day Zorua',
  event_title_ppk: 'PPK',
  gofest2021_day1: 'GO Fest 2021 Day 1',
  gofest2021_day2: 'GO Fest 2021 Day 2',
  gofest2026: 'GO Fest 2026',
  gofest2026_tag: 'GO Fest 2026',
  gofest_2021_band_cheery: 'GO Fest 2021 Band Cheery',
  gotour2022: 'GO Tour 2022',
  gotour_kanto: 'GO Tour Kanto',
  id_potw_2026_title: 'ID POTW 2026',
  in_fol_2026_event_title: 'IN FOL 2026',
  pokemon_run_2026_taiwan_title: 'Pokémon Run 2026 Taiwan',
  quest_title_Dec20CD: 'Dec 20 CD',
  safari_city_2025_amsterdam_title: 'Safari City 2025 Amsterdam',
  safari_city_2026_brisbane_title: 'Safari City 2026 Brisbane',
  safari_city_2026_munich_title: 'Safari City 2026 Munich',
  ticket_decembercd: 'December CD',
  tv_title_go_tour_2026_global: 'GO Tour 2026 Global',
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

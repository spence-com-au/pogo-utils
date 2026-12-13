/**
 * An event title: the name Search offers for an event key, the game's own id for an event badge a Pokémon was caught
 * under, which is all the export gives. `safari_city_2026_munich_title` is offered as `Safari City 2026 Munich`.
 *
 * `event(…)` matches the reader's text against the key alone, case, spaces, punctuation and accents folded out of both,
 * so a title only spaces, capitalises and accents its key's own letters and never spells an abbreviation out: `gowa`
 * is `GOWA` and not GO Wild Area, which picked from the list would then find nothing. The test holds every title to
 * that, over the keys of a real export.
 */

import { capitalise } from '../pokemon/names.js';

/** What the game wraps a key in to say which string it is, rather than which event: `badge_…`, `…_event_name`. */
const PREFIX = /^(?:badge|event_title|quest_title|tv_title|ticket)_/u;
const SUFFIX = /_(?:event_name|event_title|title|tag)$/u;

/** A country code the game starts a regional event's key with, as `in_fol_2026_event_title` is India's. */
const COUNTRY = /^(id|in)_/u;

/** The words capitals alone get wrong, by the word folded to lower case. */
const SPELLINGS: Readonly<Record<string, string>> = {
  go: 'GO',
  gofest: 'GO Fest',
  gotour: 'GO Tour',
  gowa: 'GOWA',
  pokemon: 'Pokémon',
  cd: 'CD',
  potw: 'POTW',
  fol: 'FOL',
  ppk: 'PPK',
};

/** A word that runs a Community Day's `cd` onto the month before it, as `ticket_decembercd` does. */
const RUN_ON_CD = /^(\p{Letter}+)cd$/iu;

const word = (raw: string): string => {
  const spelt = SPELLINGS[raw.toLowerCase()];

  if (spelt !== undefined) {
    return spelt;
  }

  const runOn = RUN_ON_CD.exec(raw);

  return runOn?.[1] === undefined ? capitalise(raw) : `${capitalise(runOn[1])} CD`;
};

/** An event key as Search offers it: `gofest2021_day1` is `GO Fest 2021 Day 1`. */
export function eventTitle(key: string): string {
  const bare = key.replace(PREFIX, '').replace(SUFFIX, '');
  const country = COUNTRY.exec(bare)?.[1];
  const rest = country === undefined ? bare : bare.slice(country.length + 1);

  const words = rest
    .replaceAll('_', ' ')
    .replace(/(\p{Lowercase_Letter})(\p{Uppercase_Letter})/gu, '$1 $2')
    .replace(/(\p{Letter})(\p{Number})/gu, '$1 $2')
    .replace(/(\p{Number})(\p{Letter})/gu, '$1 $2')
    .split(' ')
    .filter((one) => one !== '')
    .map(word);

  const title = [...(country === undefined ? [] : [country.toUpperCase()]), ...words].join(' ');

  // A key that is all wrapping, should the game ever send one, is offered as it is rather than as nothing.
  return title === '' ? key : title;
}

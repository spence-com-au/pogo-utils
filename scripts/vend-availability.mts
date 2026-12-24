/**
 * Writes `src/pokemon/availability.json`, the Pokémon not yet in Pokémon GO and those in it without a shiny, which
 * `src/pokemon/pokedex.ts` reads. `src/pokemon/availability.mts` says which lists they come from.
 *
 * In `src/` rather than `data/` because the bundle inlines it, as it does the two files `vend-game-master.mts` writes
 * there for the Search page.
 *
 * `vend.yaml` runs this on a schedule and pushes what moved straight to `master`, so a run that would take a Pokémon
 * out of the game, or its shiny away, is refused: neither happens, and a list that came back short or with a field
 * renamed looks like exactly that. The clock is read because the checklist dates shinies ahead, and one still to come
 * is left out until its day, in UTC. The tests read a frozen copy of the file, so one that moves fails none of them.
 *
 * Usage, from the repository root:
 *
 *   pnpm vend:availability
 *     Download PvPoke's game master and Leek Duck's shiny checklist and write `src/pokemon/availability.json`.
 *
 * `--help` or `-h` prints this.
 */

import { fetchOk } from '../src/core/fetch-ok.mts';
import { type GameData } from '../src/core/game-master.mts';
import { flagsOf } from '../src/core/node/flags.mts';
import { said } from '../src/errors.ts';
import { GAME_MASTER } from '../src/generated.ts';
import {
  availabilityOf,
  withdrawn,
  type Availability,
  type ChecklistShiny,
  type PvPokeEntry,
} from '../src/pokemon/availability.mts';
import POKEMON from '../src/pokemon/pokedex.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import prettier from 'prettier';

flagsOf(import.meta.url);

const AVAILABILITY = 'src/pokemon/availability.json';
const PVPOKE = 'https://raw.githubusercontent.com/pvpoke/pvpoke/master/src/data/gamemaster.json';
const CHECKLIST = 'https://leekduck.com/shiny/pms.json';

const download = async (url: string): Promise<unknown> => {
  try {
    return await (await fetchOk(url)).json();
  } catch (error) {
    throw new Error(`${url}: ${said(error)}`, { cause: error });
  }
};

const [{ pokemon: pvpoke }, checklist] = (await Promise.all([download(PVPOKE), download(CHECKLIST)])) as [
  { pokemon: PvPokeEntry[] },
  ChecklistShiny[],
];
const { forms } = JSON.parse(readFileSync(GAME_MASTER, 'utf8')) as GameData;
const previous = JSON.parse(readFileSync(AVAILABILITY, 'utf8')) as Availability;
const next = availabilityOf(POKEMON, { pvpoke, checklist, forms }, new Date());
const lost = withdrawn(previous, next);

if (lost.length > 0) {
  throw new Error(
    `${PVPOKE} and ${CHECKLIST} no longer have ${lost.join(', ')} in the game, or with a shiny, so nothing is ` +
      `written. Where they are right, or \`pokedex.ts\` has only just gained one, add it to ${AVAILABILITY} by hand`,
  );
}

const options = await prettier.resolveConfig(AVAILABILITY);

writeFileSync(AVAILABILITY, await prettier.format(JSON.stringify(next), { ...options, filepath: AVAILABILITY }));

console.error(
  `${AVAILABILITY}: ${next.unreleased.length} not in the game and ${next.shinyless.length} without a shiny`,
);

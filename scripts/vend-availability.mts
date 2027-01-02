/**
 * Writes `src/pokemon/availability.json`, the Pokémon not yet in Pokémon GO and those in it, and the costumes, without
 * a shiny, which `src/pokemon/pokedex.ts` reads. `src/pokemon/availability.mts` says which lists they come from.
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

import { fetchJson } from '../src/core/fetch-ok.mts';
import type { GameData } from '../src/core/game-master.mts';
import { flagsOf, reportFailure } from '../src/core/node/flags.mts';
import { itemised, jsonFor, vendText } from '../src/core/node/vended-file.mts';
import { PVPOKE_GAME_MASTER } from '../src/core/pvpoke.mts';
import { GAME_MASTER } from '../src/generated.ts';
import {
  availabilityOf,
  CHECKLIST,
  withdrawn,
  type Availability,
  type ChecklistShiny,
  type PvPokeEntry,
} from '../src/pokemon/availability.mts';
import POKEMON from '../src/pokemon/pokedex.ts';
import { readFileSync } from 'node:fs';

flagsOf(import.meta.url);
reportFailure();

const AVAILABILITY = 'src/pokemon/availability.json';

const [{ pokemon: pvpoke }, checklist] = (await Promise.all([fetchJson(PVPOKE_GAME_MASTER), fetchJson(CHECKLIST)])) as [
  { pokemon: PvPokeEntry[] },
  ChecklistShiny[],
];
const { forms, costumeIcons } = JSON.parse(readFileSync(GAME_MASTER, 'utf8')) as GameData;
const previous = JSON.parse(readFileSync(AVAILABILITY, 'utf8')) as Availability;
const next = availabilityOf(POKEMON, { pvpoke, checklist, forms, costumeIcons }, new Date());
const lost = withdrawn(previous, next);

if (lost.length > 0) {
  throw new Error(
    `${PVPOKE_GAME_MASTER} and ${CHECKLIST} no longer have ${lost.join(', ')} in the game, or with a shiny, so ` +
      `nothing is written. Where they are right, or \`pokedex.ts\` has only just gained one, add it to ` +
      `${AVAILABILITY} by hand`,
  );
}

// A Pokémon not in the game has no shiny either, though the file lists it only as not in the game.
const without = ({ unreleased, shinyless }: Availability) => [...unreleased, ...shinyless];
const gone = (from: readonly string[], to: readonly string[]) => from.filter((name) => !to.includes(name));

vendText<Availability>(
  AVAILABILITY,
  await jsonFor(AVAILABILITY, next),
  `${next.unreleased.length} Pokémon not in the game, ${next.shinyless.length} in the game without a shiny and ` +
    `${next.shinylessCostumes.length} costumes without a shiny`,
  (was, is) => [
    ...itemised('now in the game', gone(was.unreleased, is.unreleased)),
    ...itemised('shiny now out', gone(without(was), without(is))),
    ...itemised('added costume without a shiny', gone(is.shinylessCostumes, was.shinylessCostumes)),
    ...itemised('removed costume without a shiny', gone(was.shinylessCostumes, is.shinylessCostumes)),
  ],
);

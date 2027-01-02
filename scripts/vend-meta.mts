/**
 * Writes `src/organise/pvp-meta.json`, the Pokémon in PvPoke's top 50 for Great, Ultra or Master League, which
 * `src/organise/meta.ts` counts as meta-relevant. `src/organise/pvp-meta.mts` says how PvPoke's names are read.
 *
 * In `src/` rather than `data/` because the bundle inlines it, as it does `src/pokemon/availability.json`.
 *
 * `vend.yaml` runs this on a schedule and pushes what moved straight to `master`, so rankings that came back short, or
 * that name a Pokémon the game master lacks, are refused and the file is left as it was. PvPoke ranks a new Pokémon as
 * soon as it is out, so that second refusal can mean only that `pnpm vend:game-master` has yet to catch up. Nothing
 * reads the clock and the list is in dex order, so rankings that only swap places make no diff.
 *
 * Usage, from the repository root:
 *
 *   pnpm vend:meta
 *     Download PvPoke's game master and its rankings and write `src/organise/pvp-meta.json`.
 *
 * `--help` or `-h` prints this.
 */

import { fetchJson } from '../src/core/fetch-ok.mts';
import type { GameData } from '../src/core/game-master.mts';
import { flagsOf, reportFailure } from '../src/core/node/flags.mts';
import { formCalled } from '../src/core/node/game-master-changes.mts';
import { changesOf, jsonFor, vendText } from '../src/core/node/vended-file.mts';
import { PVPOKE, PVPOKE_GAME_MASTER, type PvPokeData, type Ranking } from '../src/core/pvpoke.mts';
import { GAME_MASTER } from '../src/generated.ts';
import { pvpMetaOf, type Listing } from '../src/organise/pvp-meta.mts';
import { readFileSync } from 'node:fs';

flagsOf(import.meta.url);
reportFailure();

const PVP_META = 'src/organise/pvp-meta.json';

/** Each open league by the CP PvPoke names its rankings by, 10000 being no cap. */
const LEAGUES = { Great: 1500, Ultra: 2500, Master: 10000 };

const [pvpoke, ...rankings] = await Promise.all([
  fetchJson(PVPOKE_GAME_MASTER),
  ...Object.values(LEAGUES).map((cp) => fetchJson(`${PVPOKE}/rankings/all/overall/rankings-${cp}.json`)),
]);
const data = JSON.parse(readFileSync(GAME_MASTER, 'utf8')) as GameData;
const meta = pvpMetaOf(
  data,
  pvpoke as PvPokeData,
  Object.fromEntries(Object.keys(LEAGUES).map((league, index) => [league, rankings[index] as Ranking[]])),
);
const speciesOf = new Map(data.forms.map(({ dex, species }) => [dex, species]));

const named = (listings: readonly Listing[]) =>
  new Map(
    listings.map((one) => {
      const called = formCalled({ species: speciesOf.get(one.dex) ?? `#${one.dex}`, form: one.form });

      return [one.shadow ? `Shadow ${called}` : called, one];
    }),
  );

vendText<Listing[]>(
  PVP_META,
  await jsonFor(PVP_META, meta),
  `${meta.length} Pokémon, ${meta.filter(({ shadow }) => shadow).length} of them Shadows`,
  (was, is) => changesOf('Pokémon', named(was), named(is)),
);

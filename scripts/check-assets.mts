/**
 * Fails where something in the game has no picture here. A null `icon` or `shiny` in `data/game-master.json` is not
 * one by itself: of the 141 forms with no icon on 2027-01-02, 40 were Scatterbug's and Spewpa's patterns, which share
 * their species' picture, and the rest were not out. So each picture is asked for by a list that says what is:
 *
 * - Every shiny Leek Duck's checklist has as out, which covers the species, forms, costumes, Megas and Gigantamaxes.
 * - Every form on the Pokédex that is in the game, for the ones whose shiny is not out.
 * - Every background the game master names a picture for, since nothing says which are out.
 *
 * A script of its own rather than a check in the vends or a test, for the reason `check-game-master.mts` gives: the
 * pictures come from `pogo_assets`, which can be behind the game, and that should fail neither a vend nor a pull
 * request. `vend.yaml` runs it as a job of its own once every vend is done, and a missing picture fails that workflow.
 *
 * Usage, from the repository root:
 *
 *   pnpm check:assets
 *     Download Leek Duck's shiny checklist and name everything in the game that has no picture here.
 *
 * `--help` or `-h` prints this.
 */

import { fetchJson } from '../src/core/fetch-ok.mts';
import type { GameData } from '../src/core/game-master.mts';
import { flagsOf, reportFailure } from '../src/core/node/flags.mts';
import { GAME_MASTER } from '../src/generated.ts';
import { backgroundArt } from '../src/pokedex/icons.ts';
import { CHECKLIST, outOn, type ChecklistShiny } from '../src/pokemon/availability.mts';
import { shinyIcon } from '../src/pokemon/pogo-assets.ts';
import { speciesNamed } from '../src/pokemon/pokedex.ts';
import { SPECIES } from '../src/pokemon/species.ts';
import { declaredAsForms, placeOf, variantsOf } from '../src/pokemon/variants.ts';
import { existsSync, readFileSync } from 'node:fs';

flagsOf(import.meta.url);
reportFailure();

/**
 * The one background known to draw nothing, the 2024 World Championships' in Honolulu (#1705): `pogo_assets` has its
 * picture under another name, `lc_Wcs2024_honolulu.png`.
 */
const KNOWN = 'lc_wcs2024';

const data = JSON.parse(readFileSync(GAME_MASTER, 'utf8')) as GameData;
const out = outOn((await fetchJson(CHECKLIST)) as ChecklistShiny[], new Date());

const artwork = [
  ...data.forms,
  ...data.megas,
  ...data.costumeIcons,
  ...Object.values(data.gigantamaxIcons),
  ...Object.values(data.femaleIcons),
];

/** Every shiny picture there is, in lower case, since the checklist has Eevee's `cMay_2023` as `cMAY_2023`. */
const shinies = new Set([
  ...artwork.map(({ shiny }) => shiny?.toLowerCase()),
  ...Object.values(data.speciesIcons).map((icon) => shinyIcon(icon).toLowerCase()),
]);

const missing = out.flatMap(({ aa_fn, released_date }) => {
  const shiny = shinyIcon(`${aa_fn}.icon.png`);

  return shinies.has(shiny.toLowerCase()) ? [] : [`${shiny}, out since ${released_date}`];
});

for (const { constant, dex, name } of SPECIES) {
  const species = speciesNamed(constant);
  const variants = variantsOf(species, name, String(dex));
  const drawn = data.forms
    .filter((form) => form.dex === dex && !form.costume && form.icon !== null)
    .map(({ form }) => placeOf({ dex, name, species, variants }, form));

  // One the Pokédex cannot place, a null here, is what it draws a form with that the game master has no name for, as
  // Minior's colours are its Core Form.
  if (dex in data.speciesIcons || drawn.includes(null)) {
    continue;
  }

  for (const slot of [{ key: String(dex), name, pokemon: species }, ...variants]) {
    if (slot.pokemon.released && !declaredAsForms(slot.pokemon) && !drawn.includes(slot.key)) {
      missing.push(`${slot.name}, in the game`);
    }
  }
}

for (const [number, image] of Object.entries(data.backgroundImages)) {
  const art = backgroundArt(image, data.backgroundEffects[Number(number)] ?? null);

  if (image !== KNOWN && art !== null && !existsSync(decodeURIComponent(art))) {
    missing.push(`${art}, the background ${data.backgroundNames[Number(number)]}`);
  }
}

if (missing.length > 0) {
  throw new Error(
    `There is no picture of:\n${missing.map((one) => `  ${one}\n`).join('')}` +
      'See whether the repository `src/pokemon/pogo-assets.ts` names has one, and is still updated.',
  );
}

console.log(`The ${out.length} shinies out and all else in the game have a picture, but for the background ${KNOWN}`);

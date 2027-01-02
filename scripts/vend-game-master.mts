/**
 * Writes the site's game master: the forms, moves, type names and CP multipliers the battle tool reads the screen
 * against, and that the export and the Search page name their rows and pictures from. A page fetches this rather than
 * the two files upstream, which are 22 MB for the 0.85 MB anything here consults.
 *
 * Nothing reads the clock, so the output is a pure function of the four things `loadGameData` downloads, the version
 * beside the first and the protocol package the lockfile pins, and `git diff --quiet data/game-master.json` after a run
 * answers exactly "has the game master moved?". That holds only if all four downloads are upstream's as of now, so they
 * go into an empty directory rather than `CACHE`, and a failed one throws: in `loadGameData` for the game master and
 * the string table, and below for the two listings it does without.
 *
 * Written unpruned. Dropping the per-form move pools would take it from 0.85 MB to 0.35 MB and is the one cut worth
 * refusing: a move read off the screen is matched against its form's pool.
 *
 * It writes `src/pokemon/evolutions.json` and `src/pokemon/lines.json` from the same forms as well, which is all the
 * Search page needs of them before it has the game master, and `src/pokemon/classes.json`, which `pokedex.ts` marks its
 * species from, and runs `vend-silhouettes.mts` when their icons no longer match `data/silhouettes.json`, the outlines
 * the battle tool reads a party card against in a page. Only then, since that downloads every form icon it has no
 * current copy of, which on `vend.yaml`'s runners is all of them.
 *
 * `GAME_MASTER_VERSION` says which dump it was made from, and so moves with every dump, including one that changes
 * nothing kept here.
 *
 * And it keeps `PICTURES` holding a copy of every background picture the game master names that `pogo_assets` holds,
 * downloading only the ones whose blob in the listing has moved, so the directory is a function of upstream as well.
 *
 * `vend.yaml` runs this on a schedule and pushes what moved straight to `master`. The tests read a frozen copy of this
 * file instead, kept by `src/testing/game-master.mts`, so a re-vend that moves the counts they pin fails none of them;
 * only a test of this file itself still reads it. A re-vend still changes what the pages read: a form that shares a
 * dex, types and stamina with one already here changes which forms an HP can tell apart.
 *
 * Usage, from the repository root:
 *
 *   pnpm vend:game-master
 *     Download the game master and write `data/game-master.json`, `data/game-master-version.json`,
 *     `src/pokemon/classes.json`, `src/pokemon/evolutions.json`, `src/pokemon/lines.json` and the pictures of the
 *     backgrounds, and the silhouettes where the form icons have changed.
 *
 * `--help` or `-h` prints this.
 */

import { GAME_MASTER, GAME_MASTER_VERSION, PICTURES, SILHOUETTES } from '../src/generated.ts';
import { fetchOk } from '../src/core/fetch-ok.mts';
import { classesOf, familiesOf, linesOf } from '../src/core/game-master.mts';
import { vendPictures } from '../src/core/node/backgrounds.mts';
import { backgroundBlobs, gameMasterVersion, loadGameData } from '../src/core/node/download.mts';
import { flagsOf, reportFailure } from '../src/core/node/flags.mts';
import { formIcons, type Silhouettes } from '../src/core/silhouettes.mts';
import { BACKGROUND_BASE, BACKGROUND_DIR } from '../src/pokemon/pogo-assets.ts';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import prettier from 'prettier';

flagsOf(import.meta.url);
reportFailure();

// Ahead of the dump, so that one pushed between the two downloads is vended under the version before it. The other way
// round, the file would claim a dump the site does not hold yet. Either is put right by the next run.
const version = await gameMasterVersion();

const dir = mkdtempSync(join(tmpdir(), 'game-master-'));
const [data, listed] = await loadGameData(dir)
  .then((loaded) => [loaded, backgroundBlobs(dir)] as const)
  .finally(() => rmSync(dir, { recursive: true }));

// `loadGameData` does without the icon index rather than failing when it cannot be read, which is right for a battle
// and would vend every form's `icon` as null here.
if (data.forms.every((form) => form.icon === null)) {
  throw new Error('the icon index could not be read, so no form has an icon');
}

// It does without the listing of the backgrounds' pictures as well, and then vends each picture as the game master
// spells it, which draws nothing for the ones whose file is spelt in other capitals. Nothing in what it returns tells
// the two apart, but `cachedAs` keeps the listing in `dir` only once it has read the whole of it.
if (listed === null) {
  throw new Error(`the listing of ${BACKGROUND_DIR} could not be read, so no picture is spelt as its file is`);
}

// The game master gave 219 backgrounds the trainer profile's treatment on 2026-12-10, so none at all is the field
// renamed or moved rather than every background withdrawn, and publishing that would answer `profilebackground` no on
// every Pokémon.
if (data.profileBackgrounds.length === 0) {
  throw new Error('the game master gives no background `cardTreatment: CROP_BLEED`');
}

// Nor is a class with no species in it, which would leave every one of them ordinary on the Pokédex page and spawning
// in the wild to the feed filters.
const classes = classesOf(data.forms);

for (const [name, species] of Object.entries(classes)) {
  if (species.length === 0) {
    throw new Error(`the game master gives no species the class ${name}`);
  }
}

// Each picture the game master names, against the blob `pogo_assets` holds it as. The few it names that upstream does
// not hold have no file to copy, and draw nothing, as they did when a page fetched them from `pogo_assets` itself.
const wanted = new Map<string, string>();

for (const image of new Set(Object.values(data.backgroundImages))) {
  const blob = listed.get(`${image}.png`);

  if (blob !== undefined) {
    wanted.set(image, blob);
  }
}

// `vendPictures` removes every picture not wanted, so none wanted is the field renamed or spelt another way rather than
// every background withdrawn, and publishing that would leave every Search card without its background.
if (wanted.size === 0) {
  throw new Error(`no background the game master names is in the listing of ${BACKGROUND_DIR}`);
}

// Formatted here rather than by a `prettier --write` chained after this in `package.json`, so that running the script
// on its own cannot leave the tree failing `lint:prettier` — and through Prettier's own config resolution rather than a
// width written down twice, which is also what keeps the 30,000-line diff of a re-vend readable.
const options = await prettier.resolveConfig(GAME_MASTER);

writeFileSync(GAME_MASTER, await prettier.format(JSON.stringify(data), { ...options, filepath: GAME_MASTER }));
writeFileSync(GAME_MASTER_VERSION, `${JSON.stringify(version, null, 2)}\n`);

// The families on their own, each as the dex numbers of its species — `[4, 5, 6]` is the three the game's
// `+charmander` finds — which the Search page's Compact folds `+charmander` into `4-6` with: a file the bundle inlines
// rather than the whole game master for the page to fetch, and written here so a re-vend cannot leave the two apart.
// In `src/` rather than beside the game master because `data/` is published whole for the pages to fetch, and nothing
// fetches this. `families.test.ts` holds the two together all the same, as `silhouettes.test.mts` does the silhouettes.
const FAMILIES = 'src/pokemon/evolutions.json';

writeFileSync(
  FAMILIES,
  await prettier.format(JSON.stringify(familiesOf(data.forms)), { ...options, filepath: FAMILIES }),
);

// Each species' class, for `pokedex.ts` to mark it by without the game master fetched.
const CLASSES = 'src/pokemon/classes.json';

writeFileSync(CLASSES, await prettier.format(JSON.stringify(classes), { ...options, filepath: CLASSES }));

// The lines of the few families a regional form splits. They are inlined, as the families are, because Copy works with
// no game master fetched and has to know which `family(…)` finds less than the game's `+`.
const LINES = 'src/pokemon/lines.json';

writeFileSync(LINES, await prettier.format(JSON.stringify(linesOf(data.forms)), { ...options, filepath: LINES }));

console.error(
  `${GAME_MASTER}: batch ${version.batchId}, ` +
    `${data.forms.length} forms over ${data.species.length} species, ${data.megas.length} Megas, ` +
    `${data.moves.length} moves, ${data.types.length} types, ${data.cpm.length} levels, ` +
    `${Object.keys(data.backgrounds).length} backgrounds (${data.profileBackgrounds.length} for the profile), ` +
    `${Object.keys(data.costumes).length} numbered costumes`,
);

const pictures = await vendPictures(PICTURES, wanted, async (image) => {
  const url = `${BACKGROUND_BASE}${encodeURIComponent(image)}.png`;

  console.error(`Downloading ${url}`);

  return new Uint8Array(await (await fetchOk(url)).arrayBuffer());
});

console.error(
  `${PICTURES}: ${wanted.size} pictures, ${pictures.fetched.length} downloaded and ${pictures.removed.length} removed`,
);

// Whether the silhouettes still cover this file's form icons, by `silhouettes.test.mts`'s own check, which needs only
// the icons' names. `vend-silhouettes.mts` reads the game master from disk, so it outlines the one just written.
const silhouettes = JSON.parse(readFileSync(SILHOUETTES, 'utf8')) as Silhouettes;
const outlined = Object.entries(silhouettes).map(([icon, [species]]) => [icon, species]);

if (!isDeepStrictEqual(outlined, [...formIcons(data)])) {
  await import('./vend-silhouettes.mts');
}

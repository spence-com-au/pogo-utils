/**
 * The files this repository generates for something outside it to read, by name. Static hosting cannot list a
 * directory, so the first two hand a page what it could otherwise only learn by fetching every GPX file, and
 * `CALENDAR_FEED` is the calendar feed a calendar app subscribes to.
 *
 * Named here because several scripts and pages read them. Renaming the pair once already broke the calendar generator,
 * which spelled the old name in a script `pnpm lint` does not run: the build was dead for a commit and nothing said so.
 *
 * One relative path serves both kinds of consumer — a page resolves one against its own URL, and the pages sit at the
 * repository root, which is also where a script is run from.
 */

export const GPX_PATHS = 'data/gpx-paths.json';
export const ENTRIES_BY_EVENT = 'data/entries-by-event.json';
export const POKEMON_ICONS = 'data/pokemon-icons.json';
export const POKEMON_TYPES = 'data/pokemon-types.json';
export const CALENDAR_FEED = 'events.ics';

/**
 * The pages' two fetches, which the build has to publish where the pages ask for them: the game master that
 * `scripts/vend-game-master.mts` writes and `scripts/build-sprites.mts` also reads, and the directory
 * `scripts/assemble.mts` copies Tesseract.js's worker and cores into. A page's copy was only ever a `fetch` string,
 * which no build or lint step reads, so a path moved under it was a 404 at runtime behind a green build.
 *
 * `TESSERACT_VENDOR` ends in a slash because Tesseract.js takes it as a `corePath` it appends a file name to.
 */
export const GAME_MASTER = 'data/game-master.json';
export const TESSERACT_VENDOR = 'vendor/tesseract/';

/**
 * Which of the game's game masters the one above was made from, as `gameMasterVersion` in `src/core/node/download.mts`
 * reads it from upstream, for telling whether the vended one is behind. `scripts/vend-game-master.mts` writes the two
 * together. A file of its own because it moves with every dump, where the game master moves only when something the
 * site keeps of it has, and a page would otherwise fetch 1.5 MB again for a new version of the same thing.
 */
export const GAME_MASTER_VERSION = 'data/game-master-version.json';

/**
 * What the demo phone in `src/core/demo.mts` serves: a made-up PGSharp export the Search page judges and the Pokédex
 * marks owned species against. It is invented and holds no account. `src/search/demo.test.ts` holds it to a Pokémon for
 * every search the page offers. It keeps each Pokémon to a line, which `.prettierignore` leaves alone.
 *
 * Ten shiny Mew and an Arceus of every type, which no account can hold, are in it on purpose, as easter eggs.
 */
export const DEMO_STATS = 'src/tools/inventory/demo-export.json';

/**
 * What the demo phone in `src/battle/demo.ts` plays: a Training battle the loop won against `leader` in `league` on a
 * Pixel 8 Pro, which the Battle tab holds a run on the demo phone to. Kept by `pnpm battle run --keep-video` from the
 * leader's speech, and re-encoded by `ffmpeg` at a constant `fps` with no B-frames, a key picture every two seconds and
 * `repeat-headers=1`: cut before the Battle tab and its QR code fade in, its result held five seconds as the game holds
 * it until tapped, and the trainer name on the VS screen filled solid.
 */
export const DEMO_BATTLE = {
  clip: 'src/tools/battle/fixtures/demo-training.h264',
  fps: 30,
  leader: 'spark',
  league: 'great',
} as const;

/**
 * Where the battle's Worker is published, which `scripts/bundle.mts` builds it to and a page starts it from: no markup
 * names it, so the markup cannot be where the bundler learns of it as it learns of a page's module.
 */
export const BATTLE_WORKER = 'src/battle/worker.js';

/**
 * Every form's outline, which `scripts/vend-silhouettes.mts` writes out of the game master above and its icons, for the
 * battle tool in a page to read a party card against without fetching 40 MB of icons. Under `data/`, which the build
 * publishes whole.
 */
export const SILHOUETTES = 'data/silhouettes.json';

/**
 * The backgrounds' pictures, a PNG of each one the game master above names that `pogo_assets` holds, which
 * `scripts/vend-game-master.mts` keeps in step with upstream for the Search page to draw rather than fetch from GitHub
 * as it draws a card. In Git LFS, being some 110 MB, and under `data/`, which the build publishes whole. It ends in a
 * slash, being the directory a picture's file name is appended to.
 */
export const PICTURES = 'data/backgrounds/';

/**
 * The artifact each step of `pnpm build` writes its part of the site into, and the one tree `pnpm serve` serves.
 * `package.json`'s scripts, `.github/workflows/pages.yaml` and the ignore lists in `.gitignore`, `.htmlvalidateignore`
 * and `stylelint.config.ts` spell it as well, being configuration rather than modules. `eslint.config.ts` and Prettier
 * read it from `.gitignore`.
 */
export const DIST = 'dist';

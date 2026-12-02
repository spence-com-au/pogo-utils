/**
 * The password the Integrations panel seals every backup under, and the one the `pnpm pgsdata` CLI defaults to when
 * `--password` is left off. Its own module so the page's `pgsdata.ts` (which pulls the browser-only GPX reader through
 * `./favourites.js`) and the Node-run `scripts/pgsdata.mts` can share the constant without the CLI's resolver having to
 * chase the page's import graph.
 *
 * It is not a secret. PGSharp refuses the plain envelope on import and empty passwords at its import prompt, so the
 * page seals under a fixed one and prints it beside the button — one less input on a field that would only ever hold
 * the same value, and the reader types the same string back into PGSharp on import.
 */
export const DEFAULT_BACKUP_PASSWORD = 'pogo-utils';

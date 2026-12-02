/**
 * The password the Integrations panel pre-fills on the PGSharp backup field, and the one the `pnpm pgsdata` CLI
 * defaults to when `--password` is left off. Its own module so the page's `pgsdata.ts` (which pulls the browser-only
 * GPX reader through `./favourites.js`) and the Node-run `scripts/pgsdata.mts` can share the constant without the
 * CLI's resolver having to chase the page's import graph.
 *
 * It is not a secret. PGSharp refuses the plain envelope on import and empty passwords at its import prompt, so a
 * default lets a reader press the button and type the same string back into PGSharp without picking anything.
 */
export const DEFAULT_BACKUP_PASSWORD = 'pogo-utils';

/**
 * The site's own modules under Node, which puts thousands of cases through the parser, the judge or the composer in the
 * time the page takes for one. Import it by its absolute path, then any module of the site through `site`:
 *
 *   import { judged, site, world } from 'CHECKOUT/.claude/skills/qa-testing/scripts/modules.mts';
 *
 *   const mine = world(readFileSync(file, 'utf8'));
 *
 *   judged(mine, 'shiny & !shadow').matches?.length; // what the results panel counts, where it gives a count
 *
 *   const { compose } = await site('search/query.ts');
 *
 * What holds here still has to be seen once in the page: these are the modules alone, without the wiring between them.
 */

import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

import type { GameData } from '../../../../src/core/game-master.mts';
import { GAME_MASTER } from '../../../../src/generated.ts';
import { parseSnapshot, rowsOf, type Row } from '../../../../src/tools/inventory/snapshot.mts';
import { ZONE } from '../../../../src/tools/shot/plan.mts';

const ROOT = new URL('../../../../', import.meta.url);

// The one `launch` opens a page in, as `caught(2026)` goes by the reader's own calendar. Set it again for another.
process.env.TZ = ZONE;

/*
 * The browser's half of `src/` names its imports as they are once built, `./judge.js`, where Node reads the `.ts` file
 * in place. Registered ahead of every import below, which is why those are not at the top.
 */
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (/^\.\.?\/.*\.js$/.test(specifier)) {
        return next(specifier.replace(/\.js$/, '.ts'), context);
      }

      throw error;
    }
  },
});

/**
 * A `.ts` or `.mts` module of the site by its path under `src/`. It is untyped, as this project has no DOM to check a
 * page's types by.
 */
export const site = (path: string) => import(new URL(`src/${path}`, ROOT).href);

// What the modules read on import, or on a call a check makes of them.
(await site('testing/storage.ts')).installFakeStorage();
Object.assign(globalThis, { addEventListener: () => undefined, document: { baseURI: 'http://localhost:8000/' } });

const { judging } = await site('search/judge.ts');
const { resultsOf } = await site('search/results.ts');
const { readBox } = await site('search/complete.ts');
const { expanded, lookup } = await site('search/filters.ts');
const { emptyState } = await site('search/query.ts');

/** What the site knows of the game, which several of its modules are handed. */
export const DATA = JSON.parse(readFileSync(new URL(GAME_MASTER, ROOT), 'utf8')) as GameData;

/** An export read as the site reads it: its rows and the judge over them. */
export interface World {
  rows: Row[];
  judge: unknown;
}

/** Reads the text of an export, judging ages and years as of `now`. */
export function world(text: string, now = Date.now()): World {
  const rows = rowsOf(parseSnapshot(text), DATA);

  return { rows, judge: judging({ rows, data: DATA, now }) };
}

/**
 * What the Search page finds for `text` typed in its box. A search the export cannot settle, such as `evolve`, answers
 * the pills that were `unchecked` and no matches, where the page gives no count. One that does not read throws what the
 * box says.
 */
export function judged(
  { rows, judge }: World,
  text: string,
): { matches: Row[] } | { matches?: undefined; unchecked: string[] } {
  const { error, tree } = readBox(text);

  if (error) {
    throw new Error(error);
  }

  // An empty box, or one that only says a view such as `| sort by cp`, finds every Pokémon, as it does on the page.
  return resultsOf(expanded(tree ?? emptyState().tree, lookup()), rows, judge);
}

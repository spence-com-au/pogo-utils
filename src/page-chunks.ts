/** The chunk each page is in, for the shell to load the open one from and a battle to fetch them all ahead of. */

import type { FunctionComponent } from 'preact';

import type { Page } from './page-table.js';

/** What every page exports: a component handed the query string it is to read its own state out of. */
export type PageComponent = FunctionComponent<{ query: string }>;

/**
 * Where each page's chunk comes from. A table of thunks rather than one `import(\`./pages/${name}.js\`)`, because a
 * template literal gives esbuild nothing to resolve at build time: it would bundle every file matching the pattern, or
 * fail, and either way the seven names would no longer be checked against anything.
 */
export const PAGE_CHUNKS: Record<Page, () => Promise<{ default: PageComponent }>> = {
  events: () => import('./pages/events.js'),
  map: () => import('./pages/map.js'),
  search: () => import('./pages/search.js'),
  pokedex: () => import('./pages/pokedex.js'),
  organise: () => import('./pages/organise.js'),
  battle: () => import('./pages/battle.js'),
  integrations: () => import('./pages/integrations.js'),
};

/**
 * Fetches every page's chunk, so that each opens however long the document stays up, whatever a deploy takes away. Not
 * through `loadChunk`, which would reload the document over one that fails: that one is tried again as it is opened.
 */
export const fetchPages = () => Promise.allSettled(Object.values(PAGE_CHUNKS).map((load) => load()));

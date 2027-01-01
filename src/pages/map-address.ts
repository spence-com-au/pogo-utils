/**
 * What the Map's address says: what is typed in the filter and which entries are selected, read off a fragment and
 * written back to the one open.
 */

import type { Kind } from '../hidden-entries.js';
import { lastQuery, replaceQuery, toHash } from '../router.js';

/** What a fragment asks for by name: every entry added for an event, or the one the reader last selected. */
export type Named = { event: string } | { kind: Kind; fullName: string };

/** What an entry of each kind is named by in the fragment. */
const PARAMS: Readonly<Record<Kind, string>> = { routes: 'route', waypoints: 'waypoint' };

/** Take whatever the fragment names out of it, leaving the filter. */
export const unname = (params: URLSearchParams) =>
  ['event', ...Object.values(PARAMS)].forEach((name) => params.delete(name));

/** The address with an entry selected under what is typed in the filter, as a press on its row leaves it. */
export function addressOf({ kind, fullName }: { kind: Kind; fullName: string }, filter: string) {
  const q = filter.trim();

  return toHash('map', `${new URLSearchParams({ ...(q && { q }), [PARAMS[kind]]: fullName })}`);
}

/** What a fragment names. Nothing for an empty `event=`, which every entry added for no event would match. */
export function namedIn(fragment: string): Named | null {
  const params = new URLSearchParams(fragment);
  const event = params.get('event');

  if (event) {
    return { event };
  }

  for (const kind of ['routes', 'waypoints'] as const) {
    const fullName = params.get(PARAMS[kind]);

    if (fullName) {
      return { kind, fullName };
    }
  }

  return null;
}

/** The filter a fragment carries, which is typed into the box as the page opens. */
export const filterIn = (fragment: string) => new URLSearchParams(fragment).get('q') ?? '';

/** Change the page's query, which the address can be a moment behind, leaving the rest of it as it was. */
export function write(change: (params: URLSearchParams) => void) {
  const params = new URLSearchParams(lastQuery('map'));

  change(params);
  replaceQuery('map', `${params}`);
}

/**
 * Put an entry the reader has selected in the address, so that Back, a reload and a shared link select it again, in
 * place of whatever was selected there before it.
 */
export function record(kind: Kind, fullName: string) {
  write((params) => {
    unname(params);
    params.set(PARAMS[kind], fullName);
  });
}

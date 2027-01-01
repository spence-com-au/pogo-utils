/**
 * Fetching as the pages and the Node scripts alike do it, naming the status of a response that failed, and the type of
 * the `Download` each hands a module with files to read. In `src/core/` because it runs in a browser as well as under
 * Node: both projects check it, each against its own `fetch`.
 */

import { messageOf } from '../errors.ts';

/**
 * A response's status as a failure names it: the code, and the reason phrase after it where the server sent one.
 * HTTP/2 sends no reason phrase, so the code alone is all there is to say — trimmed here rather than where it is
 * printed, so that no space trails it whether it ends the message or something follows it: `…: 404` and
 * `…: 302, not a redirect`.
 */
export const httpStatus = (response: Response): string => `${response.status} ${response.statusText}`.trim();

/**
 * `fetch`, refusing a response that is not ok with its status alone, so each caller names the file in its own words.
 */
export async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);

  if (!response.ok) {
    throw new Error(httpStatus(response));
  }

  return response;
}

/**
 * What the JSON at `url` says, with the URL named whichever step failed: a site that cannot be reached, a status that
 * is not ok or a body that is not JSON.
 */
export async function fetchJson(url: string): Promise<unknown> {
  try {
    return await (await fetchOk(url)).json();
  } catch (error) {
    throw new Error(`${url}: ${messageOf(error)}`, { cause: error });
  }
}

/**
 * `url` fetched and read by `decode`, `file` being the name a cache keeps it under. Handed over by the caller, because
 * the callers fetch differently: `pnpm battle` keeps a week's copy under `.cache`, and a page has `fetch` and nothing
 * to keep a copy on. Decoded inside rather than after, so the CLI's `cachedAs` can drop a copy that will not decode
 * rather than read it back for the rest of the week.
 */
export type Download = <T>(file: string, url: string, decode: (bytes: Uint8Array) => T) => Promise<T>;

/**
 * How long a page that has nothing to show until a file has arrived or failed gives that file. All of the Map's files
 * together took 8.5 seconds on an emulated slow 3G connection.
 */
export const PATIENCE_MS = 15_000;

/**
 * `fetchOk`, or, where that fails, the browser's own copy from the last time, however old. For what a page fetches each
 * time it is built, so that one built again with no connection still has it. A page that says when a refresh has failed
 * needs `fetchOk`, as this hides it.
 *
 * `patience` is how many milliseconds the fetch and the reading of what it answers may take, for a page that would
 * otherwise wait for ever on a file that never arrives. The copy then has two seconds, since one that is there is there
 * at once, and where there is none the browser goes back to the network for it.
 */
export function fetchOrCached(url: string, patience?: number): Promise<Response> {
  const within = (ms?: number) => (ms === undefined ? {} : { signal: AbortSignal.timeout(ms) });

  return fetchOk(url, within(patience)).catch(() =>
    fetchOk(url, { cache: 'force-cache', ...within(patience && 2000) }),
  );
}

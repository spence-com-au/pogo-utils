/**
 * A chunk reached through `import()`, fetched from the build this document was loaded from.
 *
 * Every chunk is named for a hash of its contents, and GitHub Pages serves only the latest build, so a deploy takes the
 * old names away from a tab already open on them: the next `import()` that tab makes asks for a file that is no longer
 * there. Nothing short of a reload runs the `main.js` that names the new ones, so a failed import reloads the page
 * rather than tell a reader that a feature they did not touch is broken. The browsers word that failure three different
 * ways and Chrome alone names the file, so it is not told apart from any other: what stops a chunk that fails in the
 * new build too from reloading the page on every try is that the document the reload brings reports it instead, unless
 * another deploy has replaced that build meanwhile.
 *
 * A reload loses what the reader was typing, so a chunk is imported a second time before it, which brings one that was
 * only lost on the way. Safari's engine (WebKitGTK 2.52.6) answers a second import as it did the first, without asking
 * for the file, so there it takes the reload.
 *
 * A battle on a phone and a send to one end with the document, so while either runs nothing is reloaded and the failure
 * is reported. So is one with no connection behind it, where the browser's own error would take the place of the whole
 * site, and one of a chunk that nobody waits for. A file the reader has just opened would go with the document too, so
 * it is carried over the reload, and the failure reported where it cannot be.
 */

import { fetchOk, PATIENCE_MS } from './core/fetch-ok.mts';
import { said } from './errors.js';

/** Which build the reload is for, set across it for the document it brings to know. */
const RELOADED = 'chunks:reloaded';

/**
 * What the document before this one left under `key` for the one its reload brings, or null where it left nothing. Read
 * once as this one starts and cleared, so that the document after it, reloaded by the reader or opened in a new tab,
 * finds nothing. Where storage is blocked `sessionStorage` throws rather than answer, and nothing can be left.
 */
export function leftAt(key: string): string | null {
  try {
    const left = sessionStorage.getItem(key);

    sessionStorage.removeItem(key);

    return left;
  } catch {
    return null;
  }
}

/** Leaves `value` for `leftAt` to answer after a reload, as `loadChunk`'s `carry`: whether the browser kept it. */
export const leave = (key: string, value: string) => async () => {
  try {
    sessionStorage.setItem(key, value);

    return true;
  } catch {
    return false;
  }
};

/**
 * The build a failed import reloaded this document into, empty where that could not be told, or null where the document
 * is no such reload, which gets another try. A reload that could not be marked is never made.
 */
const reloadedInto = leftAt(RELOADED);

/** Why a chunk is not to be had while the document has something under way that a reload would end. */
export class ReloadHeldOff extends Error {}

/** What the reader can do about a chunk `loadChunk` could not load, going by what it threw. */
export const unloadedAdvice = (e: unknown) =>
  e instanceof ReloadHeldOff ? 'Try again once the phone is free.' : 'Check your connection and try again.';

/**
 * Whether the browser would ask the reader before it lets the document go, as it does while a phone is in a battle or
 * being sent filters. Heard from whatever has asked it to, so that nothing has to tell this module as well.
 */
const wouldAsk = () => !dispatchEvent(new Event('beforeunload', { cancelable: true }));

/**
 * Fetches what the document names past the cache, and answers which build it is of: the `ETag` Pages sends with
 * `main.js`, which each deploy changes, empty where a server sends none, or null where `main.js` does not arrive. That
 * is the page's one module script, where Google's for signing in, which `drive.ts` loads, is none.
 *
 * A plain reload revalidates only the document, and the entries it names are not named for their contents: Pages serves
 * them with `max-age=600`, so for ten minutes after this tab fetched them the reload would run the same `main.js`
 * again, asking for the same chunks. Fetched past the cache first, the reload finds the new ones there.
 */
export async function latestBuild(): Promise<string | null> {
  const entries = [
    ...[...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')].map((script) => script.src),
    ...[...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((link) => link.href),
  ];

  const signal = AbortSignal.timeout(PATIENCE_MS);
  const [main] = await Promise.allSettled(entries.map((url) => fetchOk(url, { cache: 'reload', signal })));

  return main?.status === 'fulfilled' ? (main.value.headers.get('ETag') ?? '') : null;
}

/**
 * What `load` imports. `carry` runs before a reload and answers whether to go on with it: true once what the reader
 * gave the page is kept for the next document, and false where that failed or nobody waits for the chunk.
 */
export async function loadChunk<T>(
  load: () => Promise<T>,
  carry: () => Promise<boolean> = () => Promise.resolve(true),
): Promise<T> {
  try {
    return await load();
  } catch (e) {
    // With no connection, a reload would trade the page for the browser's own error, and fetch nothing newer for it.
    // The browser can say that it is online over one that has died, so the site has to answer as well.
    const build = navigator.onLine ? await latestBuild() : null;

    if (build === null) {
      throw e;
    }

    try {
      return await load();
    } catch {
      // Told as it failed the first time.
    }

    if (wouldAsk()) {
      throw new ReloadHeldOff(said(e), { cause: e });
    }

    // Reloaded for once already, and nothing says that another reload would bring a newer build than that one did.
    if (reloadedInto !== null && (build === '' || build === reloadedInto)) {
      throw e;
    }

    if (!(await carry())) {
      throw e;
    }

    try {
      sessionStorage.setItem(RELOADED, build);
    } catch {
      throw e;
    }

    location.reload();

    // Never settled: the page is going, and a caller told of a failure would only say so to nobody.
    return new Promise(() => {});
  }
}

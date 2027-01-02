/**
 * Which page the fragment names, and the query string that page reads its own state out of. One document is served, so
 * the fragment carries both halves of where a reader is: `#/pokedex?q=pika&n=25`. Splitting it here is what lets each
 * page keep the state module it already had, taking a query string with no opinion about which page it is on.
 *
 * The fragment rather than a path because GitHub Pages has no rewrites: a path would need every deep link served by
 * `404.html`, which answers HTTP 404 while rendering the page — fine in a browser, a dead link to a crawler.
 */

import { cutShort } from './cut-short.js';
import { HOME, PAGES, toHash, UNDER_CONSTRUCTION, type Page } from './page-table.js';

/**
 * Re-exported so the pages keep one module to import routing from. The table lives apart because the build reads it
 * too, and this file reaches `history`.
 */
export { HOME, PAGES, toHash, UNDER_CONSTRUCTION, type Page };

/** A page and the state it was left in, which together are the whole of what a link to this site carries. */
export interface Route {
  page: Page;
  query: string;
}

/**
 * Whether this names one of the seven. A reader's URL is the input, so the names are checked against the table rather
 * than trusted — the same reading every `fromFragment` in `src/` gives the parts of a fragment it does not recognise.
 */
export const isPage = (value: string): value is Page => PAGES.some((page) => page.name === value);

export const pageOf = (name: Page) => PAGES.find((page) => page.name === name) ?? PAGES[0];

/**
 * The route a fragment describes. An unrecognised page name drops the query with it rather than handing the home page
 * a state written for somewhere else — `q` means something on the Pokédex it does not mean on the Events page.
 *
 * A name typed by hand can have a capital letter or a slash at the end and still name its page. The query is left as it
 * was written, since the case of its values matters.
 */
export function fromHash(hash: string): Route {
  const path = hash.replace(/^#\/?/, '');
  const cut = path.indexOf('?');
  const name = (cut < 0 ? path : path.slice(0, cut)).replace(/\/$/, '').toLowerCase();

  if (!isPage(name)) {
    return { page: HOME, query: '' };
  }

  return { page: name, query: cut < 0 ? '' : path.slice(cut + 1) };
}

/**
 * A route as the shell hands it down, how many times it has been arrived at again since the page was built and whether
 * its history entry is one the page added for something it opened over itself.
 */
export interface Arrival extends Route {
  visit: number;
  opened: boolean;
}

/**
 * The arrival a `hashchange` to `hash` makes, after `last`, at an entry the page added where it is `opened` and by
 * Back or Forward where it is `returned` to.
 *
 * A fragment that parses to the route the page was already handed is still a new arrival: the page has written its
 * state over the address since with `replaceQuery`, or the hash could not have changed, so the page holds something
 * other than what the reader just asked for. Handed the same `query` again, its effects keyed on it would not run, and
 * a tab clicked back to its bare fragment would keep the filter typed into it. Counting the visit gives the shell
 * something to rebuild the page on.
 *
 * A bare fragment is a new arrival after any query, since it asks for the page in its default state and an empty query
 * says nothing of what the last one did: `?event=` types into the Events page's search box and selects rows on the Map.
 *
 * Back and Forward make one whatever the query, since a page reads what its history entry holds only as it is built, as
 * `useKept` does.
 *
 * None of this holds for something a page opens over itself. The page already shows what it has just opened, and going
 * back from it is to the same page beneath, which would lose the reader's place if it were built again. Going forward
 * to it with the query the page was handed is the exception, the page having shown another since.
 */
export function arrive(last: Arrival, hash: string, opened: boolean, returned = false): Arrival {
  const next = fromHash(hash);

  const again =
    next.query === last.query ? !opened || returned : !last.opened && (next.query === '' || (returned && !opened));

  return { ...next, visit: next.page === last.page && again ? last.visit + 1 : last.visit, opened };
}

/**
 * The arrival at another history entry with the address the last one had, for which there is no `hashchange`. The page
 * shows what the address says already, so it is only for what the entry holds that this is a new visit, and going to or
 * from something the page opened over itself is not one.
 */
export const arriveBeside = (last: Arrival, hash: string, opened: boolean): Arrival =>
  opened || last.opened ? { ...last, opened } : { ...fromHash(hash), visit: last.visit + 1, opened };

/**
 * The fragment last read by `readFragment` or written by `replaceQuery`, which is the one the open page goes by. Any
 * other in the address bar is one the reader has just gone to, which the shell reads once its `hashchange` comes.
 */
let known: string | undefined;

/**
 * The query each page was last at, for its tab to go back to. Each goes into `sessionStorage` as well, for the document
 * that comes after this one: the site reloads itself after an update, and a phone reloads a browser tab it threw away
 * to save memory. A browser tab has that storage to itself, where in `localStorage` two would write over each other's.
 */
const lastQueries = new Map<Page, string>();

const lastKey = (page: Page) => `router:last:${page}`;

/** The query `page` was last at in this browser tab, or an empty one where it has not been opened. */
export function lastQuery(page: Page): string {
  const last = lastQueries.get(page);

  if (last !== undefined) {
    return last;
  }

  try {
    return sessionStorage.getItem(lastKey(page)) ?? '';
  } catch {
    return '';
  }
}

function setLastQuery(page: Page, query: string) {
  lastQueries.set(page, query);

  try {
    // Taken out first: a query the browser has no room for would leave the last one there, to come back after a reload.
    sessionStorage.removeItem(lastKey(page));
    sessionStorage.setItem(lastKey(page), query);
  } catch {
    // It still lasts for as long as this document does.
  }
}

/**
 * How often the current history entry is written over: so many times at once, then one every so many milliseconds. Past
 * 200 changes to the history in ten seconds, or 100 in Safari's engine, a browser refuses the rest, `history.back()`
 * among them, and a held arrow key steps some 30 times a second. This comes to 80 in ten seconds, which leaves room for
 * the entries a page adds. The ones at once are for all but a held key, so that a reload or a link right after a press
 * finds the address written.
 */
const AT_ONCE = 40;
const APART_MS = 250;

/** When the writes made so far would end, with `APART_MS` for each. */
let spaced = 0;

/** The writes waiting for their turn, the last there is of the entry's address and of its state. */
const waiting = new Map<'address' | 'state', () => void>();

/** The timer that will make them. */
let turn: ReturnType<typeof setTimeout> | undefined;

/** Lets go of the writes that are waiting, whose entry the reader has left. */
function drop() {
  clearTimeout(turn);
  waiting.clear();
}

/** Makes the writes that are waiting, as their turn comes or as a page is about to leave the entry they are for. */
function settle() {
  const writes = [...waiting.values()];

  drop();

  if (location.hash === known) {
    for (const write of writes) {
      spaced = Math.max(spaced, performance.now()) + APART_MS;
      write();
    }
  }
}

/** Has `write` write over `part` of the current history entry, now or in its turn, in place of one still waiting to. */
function overwrite(part: 'address' | 'state', write: () => void) {
  const wait = spaced - performance.now() - (AT_ONCE - 1) * APART_MS;

  clearTimeout(turn);
  waiting.set(part, write);

  if (wait > 0) {
    turn = setTimeout(settle, wait);
  } else {
    settle();
  }
}

/** The fragment in the address bar, read by the shell for the page it is about to show. */
export function readFragment() {
  drop();
  known = location.hash;

  const { page, query } = fromHash(known);

  setLastQuery(page, query);

  return known;
}

/**
 * Whether the address is the one the open page goes by, as `carryAddress` leaves it, and not one the reader has just
 * gone to.
 */
export const isKnown = () => location.hash === known;

/** Whether the current history entry is one `writeQuery` or `addOpened` added, which is marked in its state. */
export const isOpened = () => (history.state as { opened?: unknown } | null)?.opened === true;

/**
 * Writes a page's own state into the address bar without navigating. `replaceState` rather than assigning
 * `location.hash`, so typing in a filter does not fill the Back button with every keystroke; `pushQuery` is for the one
 * press that is worth an entry. It also fires no `hashchange`, which stops the shell reading back a fragment it has
 * just written and re-rendering the page.
 *
 * Written only over the fragment the page goes by. Over one the reader has just gone to, it would take that entry out
 * of the history, and the shell would read this page's address in its place. A page takes in the query it is handed and
 * calls this from layout effects, so that the browser cannot change the address between the two.
 *
 * While a key is held, the address can be a moment behind the page (`APART_MS`). `lastQuery` never is.
 *
 * The entry keeps its state, which is where the Events page holds the month open and `writeQuery` its mark.
 */
export function replaceQuery(page: Page, query: string) {
  if (location.hash === known) {
    setLastQuery(page, query);

    overwrite('address', () => {
      history.replaceState(history.state, '', toHash(page, query));
      readFragment();
    });
  }
}

/** The most characters of what is open that a title gives, as a search or an event's name can run past a hundred. */
const TITLE_LENGTH = 60;

/**
 * Titles the document for what `page` has `open`, ahead of the page's own title, or for the page alone with nothing
 * open. The browser lists the current history entry by it too, and names a new bookmark for it.
 *
 * Written only while the browser is at the address the page goes by, as for `replaceQuery`. A species just closed is
 * the current entry until the `history.back()` in `writeQuery` lands, and would be listed as the page beneath it. So a
 * page calls this from a layout effect that runs after its address is written and each time it is drawn, which it is
 * again once the shell has read where Back went.
 */
export function writeTitle(page: Page, open = '') {
  if (location.hash === known) {
    document.title = [cutShort(open.trim(), TITLE_LENGTH), pageOf(page).title].filter(Boolean).join(' · ');
  }
}

/**
 * Has the current history entry hold `held` beside what else it holds, for a page to read as the reader returns to the
 * entry or reloads it. As far behind the page as the address can be while a key is held.
 */
export const replaceHeld = (held: Readonly<Record<string, unknown>>) =>
  overwrite('state', () => history.replaceState({ ...history.state, ...held }, ''));

/**
 * `replaceQuery` for one press that puts another query in place of one the reader built, over an entry of its own, so
 * that Back returns to what was built.
 *
 * Added at its new address rather than at the old one for a write to go over, since an entry with the address of the
 * last is one the shell takes for a new visit.
 */
export function pushQuery(page: Page, query: string) {
  if (location.hash === known) {
    settle();
    history.pushState(null, '', toHash(page, query));
    readFragment();
  }
}

/**
 * Adds a history entry for something a page opens over itself that has no address of its own, so that Back closes it.
 * What was opened is `held` in the entry's state, for the page to open again where the reader returns to the entry.
 */
export function addOpened(held: Readonly<Record<string, unknown>>) {
  settle();

  // For a browser that `keepScroll` leaves to its own restoration, as in `writeQuery`.
  history.scrollRestoration = 'manual';
  history.pushState({ ...held, opened: true }, '');
}

/** Has the entry `addOpened` added hold `held` instead, as the reader steps on from what was opened. */
export const replaceOpened = (held: Readonly<Record<string, unknown>>) =>
  overwrite('state', () => {
    // The reader may have gone back since, to an entry that holds something else opened, as a group under a Pokémon.
    if (isOpened() && Object.keys(held).every((name) => name in history.state)) {
      history.replaceState({ ...held, opened: true }, '');
    }
  });

/**
 * Has the entry gone back to, from one added over it for something opened, take `address`, the one that was left with,
 * so that Back takes away what was opened and not what the reader has changed since. For a `popstate`, which comes
 * before the shell reads the address.
 */
export function carryAddress(address = known) {
  if (address !== undefined && location.hash !== address) {
    history.replaceState(history.state, '', address);
  }
}

/**
 * How a page that opens something over itself is to write its address, from whether the address names something open
 * already, whether the page has something open `now` and whether the history entry was `opened` by adding it.
 *
 * An entry is added as something opens, so that Back closes it, and taken off again as it closes. One that a link
 * opened has nothing of the page's beneath it, and going back from that would leave the site.
 */
export const howToWrite = (named: boolean, now: boolean, opened: boolean): 'add' | 'back' | 'replace' =>
  now && !named ? 'add' : named && !now && opened ? 'back' : 'replace';

/**
 * `replaceQuery` for a page that opens something over itself, where `names` is whether a query names something open.
 *
 * An entry is added by assigning the fragment, which has the shell hear of it. After a `pushState` it would still hold
 * the query from before, and going back to that would count as a new visit.
 */
export function writeQuery(page: Page, query: string, names: (query: string) => boolean) {
  if (location.hash !== known) {
    return;
  }

  // By the query the page was last at, which the address may still be waiting for.
  switch (howToWrite(names(lastQuery(page)), names(query), isOpened())) {
    case 'add':
      settle();

      // For a browser that `keepScroll` leaves to its own restoration, which would take a reader who has stepped on
      // from what they opened back to where they opened it.
      history.scrollRestoration = 'manual';
      location.hash = toHash(page, query);
      history.replaceState({ opened: true }, '');
      readFragment();
      break;

    case 'back':
      settle();

      // What closes it can change the rest of the query too, as opening a saved filter does.
      addEventListener('popstate', () => carryAddress(toHash(page, query)), { once: true });
      history.back();

      // It lands a moment later. Until the shell has read where, a write would be over the entry being left.
      known = undefined;
      break;

    case 'replace':
      replaceQuery(page, query);
  }
}

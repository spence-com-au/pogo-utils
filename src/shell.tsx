/**
 * The one document's shell: the tab bar, and whichever page the fragment names below it.
 *
 * Each page is reached through `import()` rather than imported outright, which is what keeps the seven off each other's
 * download — Leaflet is 164KB, and imported statically it would land in the bundle every reader fetches to look at the
 * events calendar. A dynamic import is a split point to esbuild.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { loadChunk, unloadedAdvice } from './chunks.js';
import { said } from './errors.js';
import { greyed } from './focus.js';
import { Nav } from './nav.js';
import { PAGE_CHUNKS, type PageComponent } from './page-chunks.js';
import { ReadBar } from './phone.js';
import {
  arrive,
  arriveBeside,
  fromHash,
  isKnown,
  isOpened,
  pageOf,
  readFragment,
  UNDER_CONSTRUCTION,
  writeTitle,
  type Arrival,
  type Page,
} from './router.js';

/**
 * The route the address bar currently describes.
 *
 * `hashchange` is what moves it, or going to another history entry with the same address. The pages write their own
 * state back with `replaceState`, or `pushState` where one press throws a search away, and neither fires such an event
 * — deliberately, since a page re-reading a fragment it had just written would be told to adopt the state it is already
 * in, once per keystroke. What is left to this is arrival: a link followed in, a tab clicked, and the Back button,
 * which are the three ways a reader changes page.
 */
function useRoute(): Arrival {
  const [route, setRoute] = useState<Arrival>(() => ({ ...fromHash(readFragment()), visit: 0, opened: isOpened() }));

  // A layout effect, so that it listens before the browser can change the address again. An ordinary one waits for the
  // first paint, and a Back pressed before then would be heard by nobody.
  useLayoutEffect(() => {
    const entries = 'navigation' in window ? navigation : null;
    let returned = false;

    // Sent before the `hashchange`, which does not say what made it, and with none after it where both entries have one
    // address. A page writing its address sends one of these too.
    const moved = ({ navigationType, from }: NavigationCurrentEntryChangeEvent) => {
      if (navigationType === 'traverse' || navigationType === 'push') {
        returned = navigationType === 'traverse';

        if (from.url === entries?.currentEntry?.url) {
          setRoute((last) => arriveBeside(last, readFragment(), isOpened()));
        }
      }
    };

    const reread = () => {
      // The page took its address along as something closed over it, so it shows what that says and is not built again.
      const shown = isKnown();

      setRoute((last) => {
        const next = arrive(last, readFragment(), isOpened(), returned);

        return shown ? { ...next, visit: last.visit } : next;
      });
    };

    entries?.addEventListener('currententrychange', moved);
    addEventListener('hashchange', reread);

    return () => {
      entries?.removeEventListener('currententrychange', moved);
      removeEventListener('hashchange', reread);
    };
  }, []);

  return route;
}

/**
 * The component for a page, once its chunk has arrived.
 *
 * `null` while it is in flight, which is a frame or two from cache and a round trip on a first visit, or seconds on a
 * slow connection, when the shell says the page is loading. The load is guarded by the page it was started for:
 * switching tabs twice quickly resolves the two imports in whichever order the network gives them, and without the
 * check the first to arrive would paint over the page the reader is actually on.
 *
 * A failure is kept with its page too: the effect that clears it runs only after the next page has painted, which would
 * otherwise name the next page beside the last one's error. Every arrival loads again, not only one at a new page, so a
 * page whose chunk failed is retried by arriving at it again rather than only by leaving it and coming back. A page
 * already loaded gets the same module straight back. A press of the page's own tab is an arrival only where it changes
 * the address, so `retry` is there for that press as well as for Try again. The failure stays while the page is tried
 * again, so that the button keeps the focus where it fails again.
 */
function usePageComponent({ page, query, visit }: Arrival) {
  const [loaded, setLoaded] = useState<{ page: Page; Component: PageComponent } | null>(null);
  const [failed, setFailed] = useState<{ page: Page; advice: string; retrying: boolean } | null>(null);
  const [retries, setRetries] = useState(0);

  const unloaded = failed?.page === page;
  const retry = () => setRetries((was) => was + 1);

  useEffect(() => {
    let current = true;

    setFailed((was) => (was?.page === page ? { ...was, retrying: true } : null));

    // Nobody waits for it once the reader has gone to another page, so nothing is reloaded for it then.
    loadChunk(PAGE_CHUNKS[page], () => Promise.resolve(current))
      .then((module) => {
        if (current) {
          setLoaded({ page, Component: module.default });
          setFailed(null);
        }
      })
      .catch((error: unknown) => {
        // The reason is the browser's own words, and names a file of the build.
        console.error(`${page}: ${said(error)}`);

        if (current) {
          setFailed({ page, advice: unloadedAdvice(error), retrying: false });
        }
      });

    return () => {
      current = false;
    };
  }, [page, query, visit, retries]);

  // A page that failed loads by itself once the connection is back. Fetched first without `retry`, which greys Try
  // again for as long as it takes: `online` says only that there is a network, and one with no connection behind it can
  // leave the chunk waiting for minutes.
  useEffect(() => {
    if (!unloaded) {
      return;
    }

    let current = true;

    const online = () =>
      void PAGE_CHUNKS[page]().then(
        () => current && retry(),
        () => {},
      );

    addEventListener('online', online);

    return () => {
      current = false;
      removeEventListener('online', online);
    };
  }, [page, unloaded]);

  return {
    Component: loaded?.page === page ? loaded.Component : null,
    failed: unloaded ? failed : null,
    retry,
  };
}

/**
 * Names the open page on the document, for the two things that are the document's rather than a page's.
 *
 * The title is what a bookmark and a tab strip read. A page that is `drawn` writes its own, which says what is open on
 * it, so this one stands while the page loads and where it could not be loaded. The `data-page` attribute is what the
 * stylesheets are scoped by: the Map page's sheet lays out a full viewport that does not scroll, and the page sheets
 * between them define `.grid`, `.chip` and `.controls` differently, none of which may reach the other pages in the one
 * document they share.
 *
 * A layout effect, which Preact runs before the browser paints, because the page loaded last is still held: arriving
 * back at it renders it in the same commit as the route change, and an ordinary effect would let that first frame draw
 * it under the last page's styles.
 */
function useDocument(page: Page, drawn: boolean) {
  useLayoutEffect(() => {
    document.body.dataset['page'] = page;
  }, [page]);

  useLayoutEffect(() => {
    if (!drawn) {
      writeTitle(page);
    }
  });
}

/**
 * Puts the focus on the heading of a page that a link on another one opened, which has a screen reader say which page
 * it is. The link went with its own page and took the focus along, where a tab in the bar keeps it. A page that gave
 * the focus to something as it was drawn is left alone, and so is the first page drawn, which no link here opened. Not
 * where that one `failed` to load, since Try again goes as the page is drawn and takes the focus along too.
 */
function useHeading(page: Page, drawn: boolean, failed: boolean) {
  const first = useRef(true);

  useEffect(() => {
    if (failed) {
      first.current = false;
    }

    if (!drawn) {
      return;
    }

    const heading = document.querySelector<HTMLElement>('h1');

    if (!first.current && heading && document.activeElement === document.body) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }

    first.current = false;
  }, [page, drawn, failed]);
}

export function Shell() {
  const route = useRoute();
  const { page, query, visit } = route;
  const { Component, failed, retry } = usePageComponent(route);

  useDocument(page, Component !== null);
  useHeading(page, Component !== null, failed !== null);

  return (
    <>
      <Nav current={page} retry={failed ? retry : undefined} />

      {/* The read bar, on every page as the phone control it belongs to is. Nothing until a read waits for a press. */}
      <ReadBar />

      {UNDER_CONSTRUCTION.has(page) && (
        <div class="construction" role="note">
          🚧 This page is under construction. Parts of it may be missing or change.
        </div>
      )}

      {/*
       * `Component` is keyed by page, so switching tabs builds a new component rather than handing the next page the
       * mounted state of the last one. Two pages that both open on a `<dialog>` or hold a Leaflet map are not
       * interchangeable, however alike their trees look to the reconciler. The visit is in the key for the arrivals the
       * page could not tell from its `query` alone, which `arrive` counts.
       */}
      {failed ? (
        <p class="unloaded" role="alert">
          Could not load the {pageOf(page).label} page. {failed.advice}
          <button type="button" class="run" {...greyed(failed.retrying, retry)}>
            Try again
          </button>
        </p>
      ) : Component ? (
        <Component key={`${page}#${visit}`} query={query} />
      ) : (
        <p class="status loading" role="status">
          Loading…
        </p>
      )}
    </>
  );
}

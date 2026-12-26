/**
 * The one document's shell: the tab bar, and whichever page the fragment names below it.
 *
 * Each page is reached through `import()` rather than imported outright, which is what keeps the six off each other's
 * download — Leaflet is 164KB, and imported statically it would land in the bundle every reader fetches to look at the
 * events calendar. A dynamic import is a split point to esbuild.
 */

import type { FunctionComponent } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { loadChunk } from './chunks.js';
import { said } from './errors.js';
import { Nav } from './nav.js';
import { ReadBar } from './phone.js';
import {
  arrive,
  arriveBeside,
  fromHash,
  isOpened,
  pageOf,
  readFragment,
  UNDER_CONSTRUCTION,
  type Arrival,
  type Page,
} from './router.js';

/** What every page exports: a component handed the query string it is to read its own state out of. */
export type PageComponent = FunctionComponent<{ query: string }>;

/**
 * Where each page's chunk comes from. A table of thunks rather than one `import(\`./pages/${name}.js\`)`, because a
 * template literal gives esbuild nothing to resolve at build time: it would bundle every file matching the pattern, or
 * fail, and either way the six names would no longer be checked against anything.
 */
const PAGES: Record<Page, () => Promise<{ default: PageComponent }>> = {
  events: () => loadChunk(() => import('./pages/events.js')),
  map: () => loadChunk(() => import('./pages/map.js')),
  search: () => loadChunk(() => import('./pages/search.js')),
  pokedex: () => loadChunk(() => import('./pages/pokedex.js')),
  battle: () => loadChunk(() => import('./pages/battle.js')),
  integrations: () => loadChunk(() => import('./pages/integrations.js')),
};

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

    const reread = () => setRoute((last) => arrive(last, readFragment(), isOpened(), returned));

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
 * the address, so a page that failed comes with a `retry` for that press.
 */
function usePageComponent({ page, query, visit }: Arrival) {
  const [loaded, setLoaded] = useState<{ page: Page; Component: PageComponent } | null>(null);
  const [failed, setFailed] = useState<Page | null>(null);
  const [retries, setRetries] = useState(0);

  useEffect(() => {
    let current = true;

    setFailed(null);

    PAGES[page]()
      .then((module) => {
        if (current) {
          setLoaded({ page, Component: module.default });
        }
      })
      .catch((error: unknown) => {
        // The reason is the browser's own words, and names a file of the build.
        console.error(`${page}: ${said(error)}`);

        if (current) {
          setFailed(page);
        }
      });

    return () => {
      current = false;
    };
  }, [page, query, visit, retries]);

  return {
    Component: loaded?.page === page ? loaded.Component : null,
    failed: failed === page,
    retry: failed === page ? () => setRetries(retries + 1) : undefined,
  };
}

/**
 * Names the open page on the document, for the two things that are the document's rather than a page's.
 *
 * The title is what a bookmark and a tab strip read. The `data-page` attribute is what the stylesheets are scoped by:
 * the Map page's sheet lays out a full viewport that does not scroll, and the page sheets between them define `.grid`,
 * `.chip` and `.controls` differently, none of which may reach the other pages in the one document they share.
 *
 * A layout effect, which Preact runs before the browser paints, because the page loaded last is still held: arriving
 * back at it renders it in the same commit as the route change, and an ordinary effect would let that first frame draw
 * it under the last page's styles.
 */
function useDocument(page: Page) {
  useLayoutEffect(() => {
    document.title = pageOf(page).title;
    document.body.dataset['page'] = page;
  }, [page]);
}

/**
 * Puts the focus on the heading of a page that a link on another one opened, which has a screen reader say which page
 * it is. The link went with its own page and took the focus along, where a tab in the bar keeps it. A page that gave
 * the focus to something as it was drawn is left alone, and so is the first page drawn, which no link here opened.
 */
function useHeading(page: Page, drawn: boolean) {
  const first = useRef(true);

  useEffect(() => {
    if (!drawn) {
      return;
    }

    const heading = document.querySelector<HTMLElement>('h1');

    if (!first.current && heading && document.activeElement === document.body) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }

    first.current = false;
  }, [page, drawn]);
}

export function Shell() {
  const route = useRoute();
  const { page, query, visit } = route;
  const { Component, failed, retry } = usePageComponent(route);

  useDocument(page);
  useHeading(page, Component !== null);

  return (
    <>
      <Nav current={page} retry={retry} />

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
          Could not load the {pageOf(page).label} page. Check your connection and try again.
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

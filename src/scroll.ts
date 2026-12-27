/**
 * Keeps the reader's place on a page through Back, Forward and a reload.
 *
 * The browser's own restoration scrolls once, before the shell has drawn the page being gone back to, so a document one
 * window tall holds it to the top. The place is kept here instead, and scrolled to as the page grows.
 *
 * It is kept as the history entry's state in the Navigation API, which lasts as long as the entry does and is gone with
 * it. `replaceQuery` clears that state, which loses nothing: it is read on arrival, before a page can write its query,
 * and written as the reader leaves. A browser without the API is left to its own restoration.
 *
 * As the page is hidden, the place goes into `history.state` too. Firefox and WebKit save that with a tab they throw
 * away to save memory, and not the entry's own state, so a document that finds none goes by it as it loads. So does a
 * page that WebKit brings back from memory, at the top, as the reader comes back from another site.
 *
 * The entry's own state is read first, since a reload in Firefox leaves `history.state` with the place from when the
 * page was last in the background. And `history.state` cannot do alone: written in the `navigate` event of a link, it
 * cancels the link.
 *
 * Going back from something a page opened over itself moves nothing. The page was there beneath it all along, and has
 * followed a reader who stepped on from what they opened. One that has yet to load goes to its own place as it grows.
 */

import { isOpened } from './router.js';

/** How long a page has to load what it draws before its place is given up, so that nothing later moves the reader. */
const PATIENCE_MS = 10_000;

/**
 * What says the reader has taken over, and is not to be moved again. A press is how a scrollbar is dragged, and a
 * screen reader may send the click alone.
 */
const TAKING_OVER = ['wheel', 'touchmove', 'keydown', 'pointerdown', 'click'] as const;

/** The place `history.state` has, which is where the page was as it was last hidden. */
const lastHidden = () => (history.state as { scroll?: unknown } | null)?.scroll;

/** `root` is what grows as a page is drawn, the body being held to the window's height. */
export function keepScroll(root: HTMLElement) {
  if (!('navigation' in window)) {
    return;
  }

  let patience: ReturnType<typeof setTimeout> | undefined;

  /** The place being gone back to, until the page has had its time to reach it. */
  let place: number | null = null;

  /** Where the reader was last put, which is short of the place while the page is. */
  let put = 0;

  /** Whether the reader is still put at the place as the page grows, which is until they take over. */
  let watching = false;

  /** Whether the entry being left is one the page opened over the entry before it. */
  let over = false;

  // Called before each new height is painted, and once as the watch starts. It scrolls at every height rather than
  // until the place is reached, since what is above the place can go on filling in after that.
  const growth = new ResizeObserver(() => {
    if (place !== null) {
      scrollTo({ top: place });
      put = scrollY;
    }
  });

  const watch = () => {
    watching = true;
    growth.disconnect();
    growth.observe(root);
  };

  const unwatch = () => {
    watching = false;
    growth.disconnect();
  };

  const stop = () => {
    clearTimeout(patience);
    unwatch();
    place = null;
  };

  const restore = (kept: unknown = navigation.currentEntry?.getState()) => {
    stop();

    if (typeof kept === 'number') {
      place = kept;
      patience = setTimeout(stop, PATIENCE_MS);
      watch();
    }
  };

  // A place not reached yet is kept as it was, for a reader who leaves again before the page has loaded. Leaving can
  // take a key or a press, which is taking over, so what says they chose another place is having moved.
  const reached = () => (place !== null && scrollY === put ? place : scrollY);

  const keep = () => {
    // WebKitGTK names no entry once the reader has gone Back and Forward past one `pushState` added, and throws for a
    // state with no entry to go in.
    if (navigation.currentEntry !== null) {
      navigation.updateCurrentEntry({ state: reached() });
    }
  };

  history.scrollRestoration = 'manual';

  // The first is sent before the entry changes. The second is sent as the page is reloaded, and as it goes into the
  // background, where a phone may throw it away and reload it later. It is sent as the page is shown again too, when
  // WebKit can have put it at the top.
  navigation.addEventListener('navigate', () => {
    keep();
    over = isOpened();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      // Ahead of `keep`, since it clears the entry's own state.
      history.replaceState({ ...history.state, scroll: reached() }, '');
      keep();
    }
  });

  // Firefox forgets what is written at `visibilitychange` by a page being reloaded, and not what is written before it.
  addEventListener('beforeunload', keep);

  addEventListener('pageshow', ({ persisted }) => persisted && restore(lastHidden()));

  // An entry a link has just made starts with a copy of the last one's state, so it is not one to restore.
  navigation.addEventListener('currententrychange', ({ navigationType, from }) => {
    if (navigationType === 'traverse') {
      const loaded = place === null || scrollY === place;

      if (loaded && over && navigation.currentEntry?.index === from.index - 1) {
        stop();
      } else {
        restore();
      }
    } else if (navigationType === 'push') {
      stop();
    }
  });

  // The shell draws the page as this comes, which can be a frame after the entry changed. A page as tall as the one
  // before it never changes the height that is seen, so the watch starts again.
  addEventListener('hashchange', () => watching && watch());

  TAKING_OVER.forEach((type) => addEventListener(type, unwatch, { passive: true }));

  restore(navigation.currentEntry?.getState() ?? lastHidden());
}

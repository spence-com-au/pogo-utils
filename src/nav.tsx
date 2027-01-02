/**
 * The top tab bar, rendered from the one page table rather than written out per page.
 *
 * Every link and its `aria-current` come from that table, so a new page's tab needs no edit here and no page can show
 * two current tabs or none.
 */

import { useEffect, useRef } from 'preact/hooks';

import { isModified, showIn } from './dom.js';
import { toolOf } from './integration-tools.js';
import { Notices } from './notices.js';
import { Phone } from './phone.js';
import { lastQuery, PAGES, toHash, type Page } from './router.js';
import { Settings } from './settings.js';

/**
 * The open page's tab links its bare fragment, so clicking it puts that page back in its default state. Any other links
 * the page as the reader last left it on this visit, so looking at another page does not lose the search built on this
 * one. The query is only ever the page's own: a `q` typed into the Pokédex filter means nothing on the Map. A link here
 * is worked out as the open page changes, which is when the one left has written its last.
 *
 * `aria-current` is derived from which page is open, which is what it is for — a reader on a screen reader is told
 * which tab they are on, and the stylesheet draws the same fact from the same attribute rather than from a second
 * class.
 *
 * `retry` comes with an open page that failed to load, and loads it again as its tab is pressed. The link alone would
 * not, going to the address already open.
 */
export function Nav({ current, retry }: { current: Page; retry: (() => void) | undefined }) {
  const nav = useRef<HTMLElement>(null);

  /**
   * Bring the open tab into view where the tabs scroll, as on a narrow phone, so the one marked current is never the
   * one scrolled off the end.
   */
  useEffect(() => {
    showIn(nav.current, '[aria-current="page"]');
  }, [current]);

  /**
   * Hears a press of the open page's tab. Integrations opens at the tool last picked, so where that is the one already
   * open, a history entry for its bare fragment would be one that Back stops at with nothing to show for it. The
   * fragment goes over the entry the page is at instead, which still puts the page back in its default state. A press
   * with a key held opens the link elsewhere, which is the browser's to do.
   */
  const pressed = (event: MouseEvent) => {
    if (current === 'integrations' && !isModified(event) && toolOf(lastQuery(current)) === toolOf('')) {
      event.preventDefault();
      location.replace(toHash(current, ''));
    }

    retry?.();
  };

  return (
    <div class="topbar">
      {/*
       * The tab the keyboard reaches is brought into view too, where a browser does so only for one it can see none of.
       * Not one being pressed, which would go from under the pointer before the press clicks.
       */}
      <nav class="topnav" ref={nav} onFocusIn={() => showIn(nav.current, '.tab:focus-visible')}>
        {PAGES.map(({ name, label, icon }) => (
          <a
            key={name}
            class="tab"
            href={toHash(name, name === current ? '' : lastQuery(name))}
            title={label}
            aria-current={name === current ? 'page' : undefined}
            onClick={name === current ? pressed : undefined}
          >
            <span class="tab-icon" aria-hidden="true">
              {icon}
            </span>{' '}
            <span class="tab-label">{label}</span>
          </a>
        ))}
      </nav>

      {/*
       * Outside the `<nav>`, which scrolls sideways on a phone and so would clip the panels these open. None is a tab
       * either: the notifications go nowhere until a notice in them is chosen, and the phone and the settings belong to
       * no page.
       */}
      <Notices />
      <Phone />
      <Settings />
    </div>
  );
}

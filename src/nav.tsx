/**
 * The top tab bar, rendered from the one page table rather than written out per page.
 *
 * Every link and its `aria-current` come from that table, so a new page's tab needs no edit here and no page can show
 * two current tabs or none.
 */

import { useEffect, useRef } from 'preact/hooks';

import { Notices } from './notices.js';
import { Phone } from './phone.js';
import { PAGES, toHash, type Page } from './router.js';
import { Settings } from './settings.js';

/**
 * A tab links the page's bare fragment, so clicking one opens that page in its default state rather than carrying the
 * query across. Nothing else would make sense: a `q` typed into the Pokédex filter means nothing on the Map.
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
   * one scrolled off the end. The bar's own `scrollLeft` rather than `scrollIntoView`, which would scroll the page too.
   */
  useEffect(() => {
    const bar = nav.current;
    const tab = bar?.querySelector<HTMLElement>('[aria-current="page"]');

    if (!bar || !tab) {
      return;
    }

    const left = tab.offsetLeft - bar.offsetLeft;

    if (left < bar.scrollLeft) {
      bar.scrollLeft = left;
    } else if (left + tab.offsetWidth > bar.scrollLeft + bar.clientWidth) {
      bar.scrollLeft = left + tab.offsetWidth - bar.clientWidth;
    }
  }, [current]);

  return (
    <div class="topbar">
      <nav class="topnav" ref={nav}>
        {PAGES.map(({ name, label, icon }) => (
          <a
            key={name}
            class="tab"
            href={toHash(name)}
            title={label}
            aria-current={name === current ? 'page' : undefined}
            onClick={name === current ? retry : undefined}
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

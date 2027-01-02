/**
 * The Events page's calendar dialog: the address of the calendar feed and where to paste it, opened from the footer. A
 * link to the file would only download it, and a calendar imports a file once, without the events announced later.
 */

import type { RefObject } from 'preact';

import { useCopy } from '../copy.js';
import { CALENDAR_FEED } from '../generated.js';
import { closeOnBackdrop } from '../popover.js';
import { RECURRING_NAMES } from '../recurring-types.js';

const LEFT_OUT = new Intl.ListFormat('en-AU', { type: 'conjunction' }).format(RECURRING_NAMES);

/** The dialog, closed until the page calls `showModal()` on `dialogRef`. */
export function Subscribe({ dialogRef }: { dialogRef: RefObject<HTMLDialogElement | null> }) {
  const address = new URL(CALENDAR_FEED, document.baseURI).href;
  const { label, copied, ref, copy } = useCopy<HTMLElement>(address);

  return (
    <dialog ref={dialogRef} class="modal subscribe printed" aria-labelledby="subscribeLabel" {...closeOnBackdrop}>
      <form method="dialog">
        <h2 id="subscribeLabel">Subscribe in your calendar</h2>
        <p>Paste this address into your calendar app. It adds new events as they are announced, except {LEFT_OUT}.</p>

        <div class="address">
          <code ref={ref}>{address}</code>
          <button type="button" class={copied ? 'worked' : undefined} aria-live="polite" onClick={() => void copy()}>
            {label}
          </button>
        </div>

        <dl>
          <dt>Google Calendar</dt>
          <dd>On a computer, press + beside Other calendars, then From URL.</dd>
          <dd>
            Google treats most event times as UTC, so they can show at the wrong hour. Check the time on this page.
          </dd>
          <dt>iPhone</dt>
          <dd>In the Calendar app, press Calendars, Add Calendar, then Add Subscription Calendar.</dd>
        </dl>

        <div class="buttons">
          <button type="submit" class="done">
            Close
          </button>
        </div>
      </form>
    </dialog>
  );
}

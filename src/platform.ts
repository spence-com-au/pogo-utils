/**
 * Which phone the page is open on, for offering only the build that will install there. Read off the user agent rather
 * than off a feature, since what differs is which app store's rules the device lives under, not anything a page can
 * probe.
 *
 * iPadOS has asked for desktop pages since 13 and says `Macintosh` like a Mac does. No Mac has a touch screen, so a
 * `Macintosh` that reports touch points is an iPad. A guess either way can be wrong — a browser can be told to claim
 * anything — which is why whatever reads this keeps a way to show everything.
 */

export type Platform = 'ios' | 'android' | 'other';

/** The two fields read, so a test can hand over any device without a browser. */
export interface Device {
  readonly userAgent: string;
  readonly maxTouchPoints: number;
}

export function detectPlatform({ userAgent, maxTouchPoints }: Device): Platform {
  if (/Android/i.test(userAgent)) {
    return 'android';
  }

  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) {
    return 'ios';
  }

  return 'other';
}

/** The document's own platform, or `other` where there is no navigator to ask. */
export function currentPlatform(): Platform {
  return typeof navigator === 'undefined' ? 'other' : detectPlatform(navigator);
}

/**
 * Whether the browser deletes what a site saved once the reader has gone long enough without using it, as Safari does
 * and so every browser on iOS, being built on the same engine. How long that is has changed and is not the site's to
 * say: [WebKit gave it as seven days of use](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/),
 * and WebKitGTK 2.52 took 30 (#2636).
 *
 * Not for the site `installed` on a Home Screen or in the Dock, whose days of use are counted apart from the browser's,
 * so each of them is a day the site is used.
 *
 * Only Safari and others on its engine name a `Version/` ahead of `Safari/`, but for Android's own browsers.
 */
export function deletesUnused(device: Device, installed: boolean): boolean {
  const platform = detectPlatform(device);

  return !installed && (platform === 'ios' || (platform === 'other' && /Version\/.* Safari\//.test(device.userAgent)));
}

/** Whether the document's own browser does, or not where there is no browser to ask. */
export function currentlyDeletesUnused(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof matchMedia !== 'undefined' &&
    deletesUnused(navigator, matchMedia('(display-mode: standalone)').matches)
  );
}

/**
 * What the Copy button shows when the clipboard write is refused and the query is selected to copy by hand: the
 * platform's own copy shortcut to press, or, on a phone with no keyboard, an instruction that names no key.
 */
export function copyHint(device: Device): string {
  if (detectPlatform(device) !== 'other') {
    return 'Copy the selection';
  }

  return /Mac/.test(device.userAgent) ? 'Press ⌘C' : 'Press Ctrl+C';
}

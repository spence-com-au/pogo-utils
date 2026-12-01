/**
 * Which platform the page is open on, read off the user agent rather than off a feature: `copyHint` words the copy
 * shortcut to show when a clipboard write is refused, and what differs between platforms there is the convention — ⌘C,
 * Ctrl+C or a touch instruction — not anything a page can probe.
 *
 * iPadOS has asked for desktop pages since 13 and says `Macintosh` like a Mac does. No Mac has a touch screen, so a
 * `Macintosh` that reports touch points is an iPad. A guess either way can be wrong — a browser can be told to claim
 * anything — so the hint is advisory: the worst a wrong guess does is name the wrong shortcut.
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

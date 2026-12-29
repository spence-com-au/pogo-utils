/**
 * Whether this context can reach a phone over WebUSB and play a battle, apart from `webusb.ts` so the phone panel and
 * the Battle page can ask without loading Tango. WebUSB is a Chromium API, so Firefox and Safari have none, nor has any
 * browser on iOS. Chrome on Android has it, but nobody plugs one phone into another, so a phone or a tablet counts as
 * unable to reach one whatever its browser has. A battle, the demo phone's recorded one as well, is watched with
 * WebCodecs' `VideoDecoder`, which Firefox for Android has not got. Both need a secure context, which is `localhost`
 * and the published site but not the LAN address `pnpm serve` prints.
 */

import { detectPlatform, type Device } from '../../platform.js';

/** The fields read, so a test can hand over any context without a browser. */
export interface Context {
  readonly navigator?: Partial<Device> & { readonly usb?: unknown };
  readonly VideoDecoder?: unknown;
  readonly isSecureContext?: boolean;
}

/**
 * What to tell a reader whose browser cannot do something, which `unable` says, or whose page is not secure, which
 * `needs` opens by saying what is held back there.
 */
function reason(context: Context, unable: string, needs: string): string {
  return context.isSecureContext
    ? unable
    : `${needs} a secure context: open this page from localhost or the published site rather than a LAN address.`;
}

/**
 * Why `context` cannot reach a phone, in words for the reader, or null where it can. The global rather than `window` by
 * default, which a Worker has none of.
 */
export function noWebUsb(context: Context = globalThis): string | null {
  const { usb, userAgent = '', maxTouchPoints = 0 } = context.navigator ?? {};

  if (detectPlatform({ userAgent, maxTouchPoints }) !== 'other') {
    return 'Open this page on a computer to connect a phone.';
  }

  return usb ? null : reason(context, 'This browser can’t connect to a phone. Use Chrome or Edge.', 'WebUSB needs');
}

/** Why `context` cannot play a battle, on the demo phone either, or null where it can. */
export function noBattles(context: Context = globalThis): string | null {
  return context.VideoDecoder
    ? null
    : reason(
        context,
        'This browser can’t play battles. Use Chrome or Edge on a computer or on Android.',
        'Battles need',
      );
}

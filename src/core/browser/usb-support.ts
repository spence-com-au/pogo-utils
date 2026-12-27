/**
 * Whether this context can reach a phone over WebUSB and play a battle, apart from `webusb.ts` so the phone panel and
 * the Battle page can ask without loading Tango. WebUSB is a Chromium API, so Firefox and Safari have none, nor has any
 * browser on iOS. A battle, the demo phone's recorded one as well, is watched with WebCodecs' `VideoDecoder`, which
 * Firefox for Android has not got. Both need a secure context, which is `localhost` and the published site but not the
 * LAN address `pnpm serve` prints.
 */

/** The fields read, so a test can hand over any context without a browser. */
export interface Context {
  readonly navigator?: { readonly usb?: unknown };
  readonly VideoDecoder?: unknown;
  readonly isSecureContext?: boolean;
}

/**
 * What to tell a reader whose browser cannot do `what`, or whose page is not secure, which `needs` opens by saying what
 * is held back there.
 */
function reason(context: Context, what: string, needs: string): string {
  return context.isSecureContext
    ? `This browser can’t ${what}. Use Chrome or Edge on a computer or on Android.`
    : `${needs} a secure context: open this page from localhost or the published site rather than a LAN address.`;
}

/**
 * Why `context` cannot reach a phone, in words for the reader, or null where it can. The global rather than `window` by
 * default, which a Worker has none of.
 */
export function noWebUsb(context: Context = globalThis): string | null {
  return context.navigator?.usb ? null : reason(context, 'connect to a phone', 'WebUSB needs');
}

/** Why `context` cannot play a battle, on the demo phone either, or null where it can. */
export function noBattles(context: Context = globalThis): string | null {
  return context.VideoDecoder ? null : reason(context, 'play battles', 'Battles need');
}

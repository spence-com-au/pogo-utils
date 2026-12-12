/**
 * Whether this context can reach a phone over WebUSB, apart from `webusb.ts` so the phone panel can ask without loading
 * Tango. WebUSB needs a secure context, which is `localhost` and the published site but not the LAN address `pnpm
 * serve` prints; and it is a Chromium API, so Firefox and Safari have none, nor has any browser on iOS.
 */

/** The two fields read, so a test can hand over any context without a browser. */
export interface Context {
  readonly navigator?: { readonly usb?: unknown };
  readonly isSecureContext?: boolean;
}

/**
 * Why `context` cannot reach a phone, in words for the reader, or null where it can. The global rather than `window` by
 * default, which a Worker has none of.
 */
export function noWebUsb(context: Context = globalThis): string | null {
  if (context.navigator?.usb) {
    return null;
  }

  return context.isSecureContext
    ? 'This browser can’t connect to a phone. Use Chrome or Edge on a computer or on Android.'
    : 'WebUSB needs a secure context: open this page from localhost or the published site rather than a LAN address.';
}

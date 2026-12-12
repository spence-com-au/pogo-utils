import { describe, expect, it } from 'vitest';

import { noWebUsb } from './usb-support.js';

describe('noWebUsb', () => {
  it('answers null where the browser has WebUSB', () => {
    expect(noWebUsb({ navigator: { usb: {} }, isSecureContext: true })).toBeNull();
  });

  it('names a browser to use where this one has no WebUSB', () => {
    expect(noWebUsb({ navigator: {}, isSecureContext: true })).toBe(
      'This browser can’t connect to a phone. Use Chrome or Edge on a computer or on Android.',
    );
  });

  // Chrome hides `navigator.usb` outside a secure context, so a LAN address looks like a browser without it.
  it('says to open the page securely where the context is not', () => {
    expect(noWebUsb({ navigator: {}, isSecureContext: false })).toMatch(/^WebUSB needs a secure context/);
  });

  it('counts a context with no navigator as having no WebUSB', () => {
    expect(noWebUsb({})).toMatch(/^WebUSB needs a secure context/);
  });
});

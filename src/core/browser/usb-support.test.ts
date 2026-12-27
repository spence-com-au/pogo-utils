import { describe, expect, it } from 'vitest';

import { noBattles, noWebUsb } from './usb-support.js';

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

describe('noBattles', () => {
  it('answers null where the browser can decode the video, with no WebUSB either', () => {
    expect(noBattles({ VideoDecoder: {}, isSecureContext: true })).toBeNull();
  });

  it('names a browser to use where this one cannot', () => {
    expect(noBattles({ navigator: { usb: {} }, isSecureContext: true })).toBe(
      'This browser can’t play battles. Use Chrome or Edge on a computer or on Android.',
    );
  });

  // Browsers hide `VideoDecoder` outside a secure context too.
  it('says to open the page securely where the context is not', () => {
    expect(noBattles({ isSecureContext: false })).toMatch(/^Battles need a secure context/);
  });
});

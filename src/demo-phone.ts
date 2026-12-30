/**
 * A phone that is not there, for a reader with none to see what the phone tabs do: held in `phoneStore` like one
 * connected over WebUSB, so the pages run their real readers against it and know nothing of the difference. What it
 * answers is `demoTransport`'s: a made-up PGSharp export, and no screen to show.
 *
 * Fetched by the phone panel only once its Try the demo phone button is pressed.
 */

import { fetchBytes } from './core/browser/fetch.js';
import type { Phone } from './core/browser/webusb.js';
import { DEMO_SERIAL } from './phone-store.js';
import { demoTransport } from './core/demo.mts';
import { logged } from './core/phone-log.mts';

export function demoPhone(): Phone {
  let hangUp = () => {};
  const disconnected = new Promise<void>((resolve) => (hangUp = resolve));

  return {
    name: 'Demo phone',
    serial: DEMO_SERIAL,
    spawn: () => Promise.reject(new Error('the demo phone plays its battle in the battle Worker alone')),
    close: () => {
      hangUp();

      return Promise.resolve();
    },
    disconnected,

    // Logged as a real phone's commands are, so the phone log can be seen, and tested, with no phone plugged in.
    transport: logged(demoTransport(fetchBytes)),
  };
}

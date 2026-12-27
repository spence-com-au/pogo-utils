/**
 * The battle's Worker, as `scripts/bundle.mts` builds it to `BATTLE_WORKER` and a page starts it from there. WebUSB is
 * reached here as on the page, a Worker being granted the devices its page was, and so is the WebAssembly Tesseract,
 * whose own workers a dedicated Worker can start as a page does. The demo phone is reached here too, its battle
 * fetched against the page's URL, as every path the site publishes is relative to the page.
 */

import { fetchBytes } from '../core/browser/fetch.js';
import { wasmEngine } from '../core/browser/ocr.js';
import { reconnect } from '../core/browser/webusb.js';
import { DEMO_BATTLE } from '../generated.js';
import { DEMO_SERIAL } from '../demo-serial.js';
import { said } from '../errors.js';
import { demoConnection } from './demo.js';
import { decodeFrames } from './feed.js';
import { host } from './host.js';

/**
 * The recording the demo phone plays. Why it did not load goes to the console, as it does for what a page loads: it is
 * the browser's own words, and names a file of the site's.
 */
const recording = (base: string) =>
  fetchBytes(new URL(DEMO_BATTLE.clip, base).href).catch((error: unknown) => {
    console.error(said(error));
    throw new Error('the demo phone’s recorded battle did not load', { cause: error });
  });

// Cancels the error of a worker of tesseract.js's own whose script did not load, nothing else here running from a blob.
// The engine fails with it in words for the reader, but the event would reach the page first, as this Worker's error,
// and end the run in the browser's words.
addEventListener('error', (event) => {
  if (event.filename.startsWith('blob:')) {
    event.preventDefault();
  }
});

host(
  self,
  async (serial, base) =>
    serial === DEMO_SERIAL ? demoConnection(await recording(base), DEMO_BATTLE.fps, decodeFrames) : reconnect(serial),
  (base) => wasmEngine(base),
);

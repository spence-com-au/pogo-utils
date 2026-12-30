/**
 * The battle's Worker, as `scripts/bundle.mts` builds it to `BATTLE_WORKER` and a page starts it from there. WebUSB is
 * reached here as on the page, a Worker being granted the devices its page was, and so is the WebAssembly Tesseract,
 * whose own workers a dedicated Worker can start as a page does. The demo phone is reached here too, its battle
 * fetched against the page's URL, as every path the site publishes is relative to the page.
 */

import { fetchBytes } from '../core/browser/fetch.js';
import { wasmEngine } from '../core/browser/ocr.js';
import { reconnect } from '../core/browser/webusb.js';
import { consoleLog, setPhoneLog } from '../core/phone-log.mts';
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

// The phone log, as on the page, each entry marked as this Worker's.
setPhoneLog(consoleLog('battle worker'));

host(
  self,
  async (serial, base) =>
    serial === DEMO_SERIAL ? demoConnection(await recording(base), DEMO_BATTLE.fps, decodeFrames) : reconnect(serial),
  (base) => wasmEngine(base),
);

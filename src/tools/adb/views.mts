/**
 * The views of the window in front, as `uiautomator dump` writes them, read by `Views.dex` in 0.3s where the dump
 * takes 2.1s on a Pixel 8 Pro: the same nodes, each with its text, class, package and bounds, which is all
 * `src/tools/search/saved.mts` reads off them. The same dex writes to the text box in it that has focus.
 */

import { type Transport } from '../../core/adb.mts';
import { runDex } from './dex.mts';

/** Where the dex is written: the shell user's own directory, which it may both write to and run from. */
const PATH = '/data/local/tmp/pogo-utils-views.dex';

/** The views of the window in front through `transport`, `dex` being `Views.dex`. Throws where the phone fails it. */
export async function viewsOf(transport: Pick<Transport, 'shell'>, dex: Uint8Array): Promise<string> {
  return new TextDecoder().decode(await runDex(transport, dex, PATH, 'Views'));
}

/**
 * Puts `text`, whatever characters it holds, in the text box that has focus, in place of what the box holds. It goes as
 * base64 of its UTF-8, whose letters are all safe to the phone's shell unquoted. Throws where no text box has focus.
 */
export async function writeText(transport: Pick<Transport, 'shell'>, dex: Uint8Array, text: string): Promise<void> {
  await runDex(transport, dex, PATH, 'Views', [btoa(String.fromCharCode(...new TextEncoder().encode(text)))]);
}

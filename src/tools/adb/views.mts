/**
 * The views of the window in front, as `uiautomator dump` writes them, read by `Views.dex` in 0.3s where the dump
 * takes 2.1s on a Pixel 8 Pro: the same nodes, each with its text, class, package and bounds, which is all
 * `src/tools/search/saved.mts` reads off them.
 */

import { type Transport } from '../../core/adb.mts';
import { runDex } from './dex.mts';

/** Where the dex is written: the shell user's own directory, which it may both write to and run from. */
const PATH = '/data/local/tmp/pogo-utils-views.dex';

/** The views of the window in front through `transport`, `dex` being `Views.dex`. Throws where the phone fails it. */
export async function viewsOf(transport: Pick<Transport, 'shell'>, dex: Uint8Array): Promise<string> {
  return new TextDecoder().decode(await runDex(transport, dex, PATH, 'Views'));
}

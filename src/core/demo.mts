/**
 * The demo phone's side of ADB: a `Transport` rather than a phone, which the phone button holds in
 * `src/demo-phone.ts` for a reader with no phone to see what the phone tabs do. Here rather than there so a test
 * can drive it under Node, through the same `Device` the pages drive it through, and in `src/core/` because Battle
 * holds it as well as the inventory's pages.
 *
 * A read of PGSharp's export answers a made-up one, which the Search page judges and the Pokédex marks owned species
 * against. It has no screen to show: nothing the pages read off the inventory takes a screenshot, and the Battle tab's
 * demo plays a recording of its own.
 *
 * The tests read that export too, and for them it holds a Pokémon the game data does not know. It is the oldest catch,
 * since Search lists the newest first and would otherwise open on it, which looks broken to a reader trying the site.
 *
 * Asked what it is, it answers as the Pixel 8 Pro the demo battle was recorded on, so the phone button's panel reads as
 * a real phone's: its properties as that phone lists them, a charge made up for it, and its screen as `wm size` lists
 * it.
 */

import { DEMO_STATS } from '../generated.ts';
import { GAME_PACKAGE, type Transport } from './adb.mts';

const PROPS = [
  '[ro.build.version.release]: [17]',
  '[ro.product.manufacturer]: [Google]',
  '[ro.product.model]: [Pixel 8 Pro]',
];

const encode = (text: string) => new TextEncoder().encode(text);

/** The Pixel 8 Pro's 1344 × 2992, scaled in its settings to the 1008 × 2244 the demo's captures were taken at. */
const SCREEN = 'Physical size: 1344x2992\nOverride size: 1008x2244';

/** Where the demo phone keeps PGSharp's export: where PGSharp writes it unless told otherwise. */
const EXPORT = '/storage/emulated/0/Download/PGSharp/PGSStats.json';

/** `read` answers a file's bytes by its path in the repository, which is where the site publishes it too. */
export function demoTransport(read: (path: string) => Promise<Uint8Array>): Transport {
  return {
    state: () => Promise.resolve('device'),

    shell: (args) => {
      const [command, action] = args;

      if (command === 'getprop') {
        return Promise.resolve(encode(PROPS.join('\n')));
      }

      // The PGSharp export the pages read: the made-up one, found where PGSharp writes it unless told otherwise.
      if (command === 'content') {
        return Promise.resolve(encode(`Row: 0 _data=${EXPORT}\n`));
      }

      if (command === 'stat') {
        return Promise.resolve(encode(`1795785573 ${EXPORT}\n`));
      }

      if (command === 'cat' && action === `'${EXPORT}'`) {
        return read(DEMO_STATS);
      }

      if (command === 'wm') {
        return Promise.resolve(encode(SCREEN));
      }

      if (command === 'dumpsys' && action === 'battery') {
        return Promise.resolve(encode('Current Battery Service state:\n  level: 76\n  scale: 100'));
      }

      if (command === 'dumpsys') {
        return Promise.resolve(encode(`mCurrentFocus=Window{0 u0 ${GAME_PACKAGE}/.Main}`));
      }

      return Promise.resolve(new Uint8Array());
    },

    screencap: () => Promise.reject(new Error('the demo phone has no screen to show')),
  };
}

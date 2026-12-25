/**
 * A dex of this repository run on the phone as the shell user, by `app_process`: `ScreenPower.dex` for
 * `screen-power.mts` and `Views.dex` for `views.mts`, each built out of the Java beside it by `scripts/build-dex.mts`.
 * Through nothing but `shell`, so that a page can run one over WebUSB as well as the CLI over `adb`.
 */

import { type Transport } from '../../core/adb.mts';

/**
 * Runs the class `main` out of `dex` with `args`, written to `path` first, since nothing guarantees one written by an
 * earlier run is still there or still this one. Resolves with what it printed, and throws with what the phone wrote
 * where it fails.
 */
export async function runDex(
  transport: Pick<Transport, 'shell'>,
  dex: Uint8Array,
  path: string,
  main: string,
  args: readonly string[] = [],
): Promise<Uint8Array> {
  // Base64's letters are all safe to the phone's shell unquoted, and some 8 KB of them go in one command.
  const encoded = btoa(String.fromCharCode(...dex));

  return transport
    .shell([
      ...['echo', encoded, '|', 'base64', '-d', '>', path],
      ...['&&', `CLASSPATH=${path}`, 'app_process', '/', main, ...args],
    ])
    .catch((error: unknown) => {
      // A transport's error repeats the command, whose dex would bury what the phone said under its base64.
      throw error instanceof Error ? new Error(error.message.replaceAll(encoded, '…'), { cause: error }) : error;
    });
}

/**
 * One `sh` held open on a phone reached over WebUSB, as `adbHeld` in `../node/adb-cli.mts` holds `adb shell`: a
 * command is one write to it rather than a process started for each. The battle's touchscreen swipes come too fast to
 * start a process for, and Send to phone's walk sends a hundred-odd commands a read. Through it, on a Pixel 8 Pro,
 * `echo` came back in 3.0ms (p50) and the touchscreen was made in 79ms.
 */

import { said } from '../../errors.js';
import { holdShell, type HeldShell } from '../held-shell.mts';
import type { Phone } from './webusb.js';

/** What `stream` says, as text, until it ends: a process's stderr, which says why it stopped where it says anything. */
export function textOf(stream: ReadableStream<Uint8Array>): () => string {
  const decoder = new TextDecoder();
  let text = '';

  void stream
    .pipeTo(new WritableStream({ write: (chunk) => void (text += decoder.decode(chunk, { stream: true })) }))
    .catch(() => undefined);

  return () => text.trim();
}

/** The shell held open on `connection`. `ended` settles once the shell has, however it ended, with why where said. */
export async function heldShell(
  connection: Pick<Phone, 'spawn'>,
): Promise<HeldShell & { ended: Promise<string | undefined> }> {
  const process = await connection.spawn(['sh']);
  const writer = process.stdin.getWriter();
  const encoder = new TextEncoder();
  const lost = (error: unknown) => new Error(`shell: ${said(error)}; is the phone still connected?`);

  const held = holdShell(
    {
      write: (text) => void writer.write(encoder.encode(text)).catch((error: unknown) => held.fail(lost(error))),

      // Killed rather than left to exit on its stdin ending: it is closed only once nothing more is to be sent, and a
      // touchscreen made on it goes with it either way.
      end: () => process.kill(),
      kill: () => process.kill(),
    },
    'shell',
  );

  // The phone's own stderr comes on stdout, `holdShell` having sent it there; what comes here is from before that.
  const errors = textOf(process.stderr);

  const ended = process.stdout.pipeTo(new WritableStream({ write: held.output })).then(
    () => {
      held.exited(errors());
      return errors() || undefined;
    },
    (error: unknown) => {
      held.fail(lost(error));
      return said(error);
    },
  );

  return { ...held, ended };
}

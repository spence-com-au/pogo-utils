/** What the `ffmpeg` tests of `video.test.mts` and `stream.test.mts` share. */

import { spawn } from 'node:child_process';

/** What `command` writes to stdout, given `input` on stdin. */
export function output(command: string, args: string[], input: Uint8Array): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'] });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.once('error', reject);
    child.once('close', (code) =>
      code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`${command} exited ${code}`)),
    );
    child.stdin.end(input);
  });
}

/** A picture's first pixel as strictly red or strictly blue, so a grey, black or broken picture is neither. */
export const colourOf = (red: number, blue: number) =>
  red > 200 && blue < 40 ? 'red' : blue > 200 && red < 40 ? 'blue' : '?';

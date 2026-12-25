/** The files a command is given to read. */

import { readFileSync } from 'node:fs';

/**
 * What is in `file`. Node names a file it cannot open, but it opens a directory and fails only as it reads from it,
 * with an error that names nothing.
 */
export function contentsOf(file: string): Buffer {
  try {
    return readFileSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EISDIR') {
      throw new Error(`${file} is a directory, not a file`, { cause: error });
    }

    throw error;
  }
}

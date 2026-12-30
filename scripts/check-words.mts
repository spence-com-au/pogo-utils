/** Fails where the repository holds a word `src/barred-words.mts` bars, naming the line. `pnpm lint:words` runs it. */

import { barredLines } from '../src/barred-words.mts';

const lines = barredLines('.');

for (const line of lines) {
  console.error(
    `${line}: holds a word barred from this repository. Replace it before pushing, since a push is public.`,
  );
}

process.exitCode = lines.length ? 1 : 0;

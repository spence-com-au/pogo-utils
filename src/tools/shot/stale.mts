/**
 * Whether the build `pnpm shot` serves is out of date, by the times of the files it was made from. A time is all it
 * goes by, so a checkout or a rebase that wrote a file again as it was counts as a change, which is why the script
 * warns of one rather than refusing to shoot.
 */

import { DIST } from '../../generated.ts';
import { globSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** What the pages are built from. */
const SOURCES = ['index.html', 'data/**/*.*', 'src/**/*.{css,mts,ts,tsx}'];

/** What is among those and on no page: the tests, what they are written with, and what runs under Node alone. */
const ELSEWHERE = ['src/**/*.test.*', 'src/**/test-*', 'src/testing/**', 'src/**/node/**', 'src/tools/{shot,watch}/**'];

/**
 * The source under `root` changed last since `dist/` was built, or undefined where none has been. A `dist/` that is
 * missing is undefined too, that being for the server to refuse.
 */
export function newerThanBuild(root = '.'): string | undefined {
  const built = statSync(join(root, DIST, 'index.html'), { throwIfNoEntry: false })?.mtimeMs ?? Infinity;

  return globSync(SOURCES, { cwd: root, exclude: ELSEWHERE })
    .map((file) => ({ file, changed: statSync(join(root, file)).mtimeMs }))
    .filter(({ changed }) => changed > built)
    .sort((a, b) => b.changed - a.changed)[0]?.file;
}

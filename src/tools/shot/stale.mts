/**
 * Whether the build `pnpm shot` serves is out of date, by the times of the files it was made from. A time is all it
 * goes by, so a checkout or a rebase that wrote a file again as it was counts as a change, which is why the script
 * warns of one rather than refusing to shoot.
 */

import { PUBLISHED } from '../../artifact.mts';
import { DIST } from '../../generated.ts';
import { globSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** What the build copies into `dist/`, each entry a file, a pattern or a directory, and the manifest it adds to. */
const COPIED = [...PUBLISHED.flatMap((entry) => [entry, `${entry}/**/*.*`]), 'manifest.json'];

/** What the build bundles, which is code and the data it imports. */
const BUNDLED = 'src/**/*.{css,dex,json,mts,ts,tsx}';

/** What is among those and on no page: the tests, what they are written with, and what runs under Node alone. */
const ELSEWHERE = [
  'src/**/*.test.*',
  'src/**/test-*',
  'src/**/fixtures/**',
  'src/testing/**',
  'src/**/node/**',
  'src/tools/{adb/screen-power,shot,watch}/**',
];

/**
 * The source under `root` changed last since `dist/` was built, or undefined where none has been. A `dist/` that is
 * missing is undefined too, that being for the server to refuse.
 */
export function newerThanBuild(root = '.'): string | undefined {
  const built = statSync(join(root, DIST, 'index.html'), { throwIfNoEntry: false })?.mtimeMs ?? Infinity;

  // A directory is left out for what is in it, its own time being when a file was last put in it or taken out.
  return [...globSync(COPIED, { cwd: root }), ...globSync(BUNDLED, { cwd: root, exclude: ELSEWHERE })]
    .map((file) => ({ file, stats: statSync(join(root, file)) }))
    .filter(({ stats }) => stats.isFile() && stats.mtimeMs > built)
    .sort((a, b) => b.stats.mtimeMs - a.stats.mtimeMs)[0]?.file;
}

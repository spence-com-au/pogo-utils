/**
 * Builds each dex in `DEXES` out of the Java beside it: `ScreenPower.dex`, which `pnpm phone screen-off` and
 * `screen-on` run on the phone, and `Views.dex`, which Send to phone reads the game's input bar with. `javac` from the
 * JDK on the path, then D8, Android's own dex compiler, fetched once from Google's Maven and held to its hash. Each dex
 * is committed, so that neither those commands nor the site's build needs a JDK; `--check` builds them again and fails
 * where one differs from what is committed, which is how CI holds the two together.
 *
 * Usage: `node scripts/build-dex.mts [--check]`
 */

import { said } from '../src/errors.ts';
import { CACHE, cachedAs } from '../src/core/node/download.mts';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const D8 = '8.13.25';
const D8_SHA256 = '0d4f2f68c4fcbc9434eff122f41feb6fb1d98efd2faa530cec1abacab1cea03d';

/** Each dex built, by its directory under `src/tools/adb/` and the class its Java holds. */
const DEXES = [
  ['screen-power', 'ScreenPower'],
  ['views', 'Views'],
] as const;

/**
 * One of the JDK's tools, its output passed through, so a compile error reads as `javac` wrote it and the line below it
 * says only which command failed. One that is not on the PATH says so, rather than `spawnSync javac ENOENT`.
 */
function jdk(tool: 'javac' | 'java', args: string[]) {
  try {
    execFileSync(tool, args, { stdio: 'inherit' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`${tool} is not on the PATH; install a JDK`, { cause: error });
    }

    throw error;
  }
}

// Everything that can throw, `parseArgs` on a bad flag and a D8 download that fails included, runs in here so the one
// `catch` below reports it.
async function build() {
  const { values: options } = parseArgs({ options: { check: { type: 'boolean', default: false } } });

  const jar = join(CACHE, 'd8', `r8-${D8}.jar`);
  await cachedAs(
    join(CACHE, 'd8'),
    `r8-${D8}.jar`,
    `https://maven.google.com/com/android/tools/r8/${D8}/r8-${D8}.jar`,
    false,
    (bytes) => {
      if (createHash('sha256').update(bytes).digest('hex') !== D8_SHA256) {
        throw new Error(`not D8 ${D8}`);
      }
    },
  );

  for (const [directory, name] of DEXES) {
    const source = fileURLToPath(new URL(`../src/tools/adb/${directory}/${name}.java`, import.meta.url));
    const dex = fileURLToPath(new URL(`../src/tools/adb/${directory}/${name}.dex`, import.meta.url));
    const work = mkdtempSync(join(tmpdir(), 'build-dex-'));

    try {
      // Java 8's class files, which join strings without the `invokedynamic` later releases use and D8 would rewrite.
      // Any warning fails the build, as `javac` is all that lints the Java, bar `options`, which warns that 8 is old.
      jdk('javac', ['--release', '8', '-Xlint:all,-options', '-Werror', '-d', work, source]);

      // Android 8 and later, well short of any phone a battle has been played on.
      const d8 = ['-cp', jar, 'com.android.tools.r8.D8', '--release', '--min-api', '26'];
      jdk('java', [...d8, '--output', work, join(work, `${name}.class`)]);

      const built = readFileSync(join(work, 'classes.dex'));

      if (!options.check) {
        writeFileSync(dex, built);
      } else if (!built.equals(readFileSync(dex))) {
        console.error(`${dex} is not what ${name}.java builds to; run node scripts/build-dex.mts and commit it`);
        process.exitCode = 1;
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
}

try {
  await build();
} catch (error) {
  console.error(said(error));
  process.exitCode = 1;
}

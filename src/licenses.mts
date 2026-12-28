/**
 * The licenses of the libraries the site ships, which `scripts/bundle.mts` publishes as one file: most of them ask for
 * their notice to come with every copy. Read out of the packages the build took something from rather than listed here,
 * so a dependency added or dropped changes the file with it.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** The directory of the package `path` is a file of, or `undefined` where it is one of the site's own. */
export const packageOf = (path: string): string | undefined =>
  /^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(path)?.[0];

/**
 * The packages already bundled into `file` when it was published, as tesseract.js's worker holds some of its own
 * dependencies. The source map beside it names them, and a file without one is taken to hold only its own package.
 *
 * One that is not installed is left out, there being no license here to read. The worker's are base64-js, buffer and
 * ieee754, which its author's bundler adds, and `worker.min.js.LICENSE.txt` names the last two.
 */
export function packagesInside(file: string): string[] {
  const own = packageOf(file);

  if (own === undefined || !existsSync(`${file}.map`)) {
    return [];
  }

  const { sources } = JSON.parse(readFileSync(`${file}.map`, 'utf8')) as { sources: string[] };
  const installed = own.slice(0, own.lastIndexOf('node_modules/'));

  return sources
    .flatMap((source) => packageOf(source) ?? [])
    .map((dir) => join(installed, dir.slice(dir.lastIndexOf('node_modules/'))))
    .filter((dir) => existsSync(dir));
}

/**
 * The name, version and license of every package that `files` came from, each package once and in the order of their
 * names. A package with no license file throws, since publishing it without one is what this is here to prevent.
 */
export function licensesOf(files: readonly string[]): string {
  const dirs = new Set(files.flatMap((file) => [packageOf(file) ?? [], packagesInside(file)].flat()));
  const texts = new Map<string, string>();

  for (const dir of dirs) {
    const { name, version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Record<string, string>;
    const licenses = readdirSync(dir).filter((file) => /^(?:licen[cs]e|copying|notice)/i.test(file));

    if (licenses.length === 0) {
      throw new Error(`The site ships ${name}, and ${dir} has no license to publish with it.`);
    }

    texts.set(`${name} ${version}`, licenses.map((file) => readFileSync(join(dir, file), 'utf8').trim()).join('\n\n'));
  }

  return [...texts]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([title, text]) => `${title}\n${'='.repeat(title.length)}\n\n${text}\n`)
    .join('\n\n');
}

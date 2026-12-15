/**
 * The tail the vend scripts for a release share: stamp the release against the file already committed, write it back
 * and say which version it holds.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { stampRelease, type Release } from '../../release.ts';

/**
 * Writes `release` to `file`, keeping the `firstSeen` of one the file already holds. Two-space and newline-terminated
 * for `prettier --check .`, as `vend-feed.mts` explains.
 */
export function writeRelease(file: string, release: Release, app: string): void {
  const previous = JSON.parse(readFileSync(file, 'utf8'));
  const vended = stampRelease(previous, release, () => new Date().toISOString());

  writeFileSync(file, `${JSON.stringify(vended, null, 2)}\n`);
  console.log(`${file}: ${app} ${release.version}`);
}

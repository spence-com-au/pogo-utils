/**
 * What the vend scripts for a release share: the one redirect hop to where the latest release is, and the tail that
 * stamps the release against the file already committed, writes it back and says which version it holds. Node-only,
 * since a browser's manual redirect is opaque, with no status or `Location` to read.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { messageOf } from '../../errors.ts';
import { stampRelease, type Release } from '../../release.ts';
import { httpStatus } from '../fetch-ok.mts';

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

/**
 * Where `url` redirects to, as an absolute URL, without following it: the one hop, read off the `Location` header, so
 * a script can stop at the destination without fetching it. Throws on anything that is not a redirect, naming `url`.
 */
export async function redirectOf(url: string): Promise<string> {
  const response = await fetch(url, { redirect: 'manual' }).catch((error: unknown) => {
    throw new Error(`${url}: ${messageOf(error)}`, { cause: error });
  });

  const location = response.headers.get('location');

  if (response.status < 300 || response.status >= 400 || location === null) {
    throw new Error(`${url}: ${httpStatus(response)}, not a redirect`);
  }

  return new URL(location, url).href;
}

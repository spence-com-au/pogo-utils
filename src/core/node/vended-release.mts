/**
 * What the vend scripts for a release share: the one redirect hop to where the latest release is, and the tail that
 * stamps the release against the file already committed, writes it back and says which version it holds. Node-only,
 * since a browser's manual redirect is opaque, with no status or `Location` to read.
 */

import { readFileSync } from 'node:fs';
import { messageOf } from '../../errors.ts';
import { stampRelease, type Release, type VendedRelease } from '../../release.ts';
import { httpStatus } from '../fetch-ok.mts';
import { vendText } from './vended-file.mts';

/**
 * Writes `release` to `file`, keeping the `firstSeen` of one the file already holds, and says which version of `app` it
 * is, with the one before it and where the new one is had where it has moved. Two-space and newline-terminated, as
 * Prettier would leave it, since `prettier --check .` reads what a vend commits.
 */
export function writeRelease(file: string, release: Release, app: string): void {
  const previous = JSON.parse(readFileSync(file, 'utf8')) as Partial<VendedRelease>;
  const vended = stampRelease(previous, release, () => new Date().toISOString());
  const versions = new Set([previous.version ?? release.version, release.version]);

  vendText<VendedRelease>(
    file,
    `${JSON.stringify(vended, null, 2)}\n`,
    `${app} ${[...versions].join(' → ')}`,
    (_, { url }) => [url],
  );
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

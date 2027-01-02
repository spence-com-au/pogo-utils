/**
 * `scripts/vend-silhouettes.mts` driven as a subprocess, for which icons it downloads and which it reads from the
 * copies it kept: a copy read once upstream has changed it would vend an outline the game no longer draws. A preload
 * answers its downloads from icons made up here, so nothing leaves the machine.
 */

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { beforeEach, expect, onTestFinished, test } from 'vitest';
import { blobOf } from './core/node/backgrounds.mts';
import { encodePng } from './core/png.mts';
import { decodeSilhouettes, type Silhouettes } from './core/silhouettes.mts';
import { GAME_MASTER, SILHOUETTES } from './generated.ts';
import { ICON_DIR } from './pokemon/pogo-assets.ts';

/** Where `ANSWER` keeps the name of each download asked of it, a line each, under the vend's working directory. */
const ASKED = 'asked.txt';

/** Answers a download with the base64 `UPSTREAM` has for the last part of its address, and any other with a 404. */
const ANSWER = `
  import { appendFileSync } from 'node:fs';

  const files = JSON.parse(process.env.UPSTREAM);

  globalThis.fetch = async (url) => {
    const name = decodeURIComponent(url.split('/').at(-1));
    const file = files[name];

    appendFileSync('${ASKED}', name + '\\n');

    return file === undefined ? new Response('', { status: 404 }) : new Response(Buffer.from(file, 'base64'));
  };`;

const VEND = join(import.meta.dirname, '../scripts/vend-silhouettes.mts');
const LISTING = `master:${ICON_DIR}`;
const NAMES = ['pm1.icon.png', 'pm2.icon.png', 'pm3.icon.png'];

/** An icon of one pixel, which outlines as a square where it is opaque and as nothing where it is not. */
const icon = (alpha: number) => encodePng({ width: 1, height: 1, data: Uint8Array.of(0, 0, 0, alpha) });
const DRAWN = icon(255);
const BLANK = icon(0);

type Upstream = Record<string, Uint8Array>;

const DRAWN_ALL: Upstream = Object.fromEntries(NAMES.map((name) => [name, DRAWN]));

const listingOf = (icons: Upstream) =>
  Buffer.from(
    JSON.stringify({
      tree: Object.entries(icons).map(([path, bytes]) => ({ path, type: 'blob', sha: blobOf(bytes) })),
    }),
  );

let cwd: string;
let copies: string;

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'pogo-silhouettes-'));
  copies = join(cwd, '.cache/inventory/icons');
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));

  mkdirSync(join(cwd, 'data'));
  writeFileSync(
    join(cwd, GAME_MASTER),
    JSON.stringify({ species: ['Bulbasaur'], forms: NAMES.map((name) => ({ species: name, icon: name })), megas: [] }),
  );
});

/** The vend run in `cwd` against `upstream`, with the icons it downloaded and the ones it vended as drawn. */
async function vend(upstream: Upstream) {
  rmSync(join(cwd, ASKED), { force: true });

  const files = Object.entries(upstream).map(([name, bytes]) => [name, Buffer.from(bytes).toString('base64')]);

  const { code, stderr } = await promisify(execFile)(
    process.execPath,
    ['--import', `data:text/javascript,${encodeURIComponent(ANSWER)}`, VEND],
    { cwd, env: { ...process.env, UPSTREAM: JSON.stringify(Object.fromEntries(files)) } },
  ).then(
    (ran) => ({ code: 0, stderr: ran.stderr }),
    (error: { code: number; stderr: string }) => error,
  );

  const vended = decodeSilhouettes(JSON.parse(readFileSync(join(cwd, SILHOUETTES), 'utf8')) as Silhouettes);

  return {
    code,
    stderr,
    downloaded: readFileSync(join(cwd, ASKED), 'utf8')
      .split('\n')
      .filter((name) => NAMES.includes(name))
      .sort(),
    drawn: [...vended].filter(([, { silhouette }]) => silhouette.includes(1)).map(([name]) => name),
  };
}

test('a second vend downloads only the icon upstream has changed, however old the copies of the rest', async () => {
  const first = await vend({ ...DRAWN_ALL, [LISTING]: listingOf(DRAWN_ALL) });

  expect(first).toMatchObject({ code: 0, downloaded: NAMES, drawn: NAMES });
  expect(first.stderr).toBe('Downloading up to 3 form icons\n');

  const lastMonth = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  NAMES.forEach((name) => utimesSync(join(copies, name), lastMonth, lastMonth));

  const changed = { ...DRAWN_ALL, 'pm2.icon.png': BLANK };
  const second = await vend({ ...changed, [LISTING]: listingOf(changed) });

  expect(second).toMatchObject({ code: 0, downloaded: ['pm2.icon.png'], drawn: ['pm1.icon.png', 'pm3.icon.png'] });
});

// The second is GitHub's raw files for the few minutes they can trail a push the listing already shows.
test.each<[string, Upstream, string]>([
  ['cannot be downloaded', {}, '404'],
  ['still downloads as it was', { 'pm2.icon.png': DRAWN }, `its bytes are blob ${blobOf(DRAWN)}`],
])('an icon upstream has changed that %s is refused, and no copy of it kept', async (_, served, why) => {
  await vend({ ...DRAWN_ALL, [LISTING]: listingOf(DRAWN_ALL) });

  const before = readFileSync(join(cwd, SILHOUETTES), 'utf8');
  const { code, stderr } = await vend({
    'pm1.icon.png': DRAWN,
    'pm3.icon.png': DRAWN,
    ...served,
    [LISTING]: listingOf({ ...DRAWN_ALL, 'pm2.icon.png': BLANK }),
  });

  expect(code).toBe(1);
  expect(stderr).toContain(`/pm2.icon.png: ${why}`);
  expect(stderr).toContain('only 2 of 3 form icons could be had, so nothing is written');
  expect(readFileSync(join(cwd, SILHOUETTES), 'utf8')).toBe(before);
  expect(readdirSync(copies).sort()).toStrictEqual(['pm1.icon.png', 'pm3.icon.png']);
});

test('with no listing to check the copies against, every icon is downloaded and the copies are left alone', async () => {
  await vend({ ...DRAWN_ALL, [LISTING]: listingOf(DRAWN_ALL) });

  const { code, stderr, downloaded, drawn } = await vend({ ...DRAWN_ALL, 'pm2.icon.png': BLANK });

  expect(code, stderr).toBe(0);
  expect(stderr).toContain('404; downloading every form icon');
  expect(downloaded).toStrictEqual(NAMES);
  expect(drawn).toStrictEqual(['pm1.icon.png', 'pm3.icon.png']);
  expect(readdirSync(copies).sort()).toStrictEqual(NAMES);
  expect(new Uint8Array(readFileSync(join(copies, 'pm2.icon.png')))).toStrictEqual(new Uint8Array(DRAWN));
});

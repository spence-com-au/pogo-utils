/**
 * The vended silhouettes against the icons they were outlined from, and against the vended game master whose forms
 * they are for; and the form icons read through a `Download`.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { SILHOUETTES } from '../generated.ts';
import { FETCH_BATCH, ICON_BASE } from '../pokemon/pogo-assets.ts';
import { siteGameMaster } from '../testing/game-master.mts';
import type { Download } from './fetch-ok.mts';
import type { GameData } from './game-master.mts';
import { decodePng } from './png.mts';
import { decodeSilhouettes, formIcons, silhouetteOfIcon, silhouettesFor, type Silhouettes } from './silhouettes.mts';

const root = new URL('../../', import.meta.url);
const LIVE = siteGameMaster();
const ASSET = JSON.parse(readFileSync(new URL(SILHOUETTES, root), 'utf8')) as Silhouettes;
const DECODED = decodeSilhouettes(ASSET);

/**
 * The form icons committed beside the battle tool's party screens, which are some of the game's own as the vend fetched
 * them.
 */
const FIXTURES = new URL('../tools/battle/fixtures/icons/', import.meta.url);
const ICONS = readdirSync(FIXTURES);

test.each(ICONS)('%s is vended as `silhouetteOfIcon` outlines it', (icon) => {
  const outline = silhouetteOfIcon(decodePng(readFileSync(new URL(icon, FIXTURES))));

  expect(DECODED.get(icon)?.silhouette).toStrictEqual(outline);
});

// The other way to drift: a re-vend of the game master that adds a form, or renames a species, without the silhouettes
// following it, which leaves that form's card unread in a page and nowhere else. In the game master's order too, as
// arrays rather than the maps `toStrictEqual` would compare regardless of order, since a vend writing them in the order
// its downloads finished would show a diff where no outline moved.
test('the silhouettes are for every form icon of the vended game master, by its species and in its order', () => {
  expect(
    [...DECODED].map(([icon, { species }]) => [icon, species]),
    'the vended game master has moved: run `pnpm vend:silhouettes`',
  ).toStrictEqual([...formIcons(LIVE)]);
});

// A party card of a Mega is drawn as the Mega, so the card is read against its artwork and named for it: Mega Mewtwo Y
// read as `?` against Mewtwo's alone, in a GO Battle League run's `party: Zacian, ?, Palkia`.
test("a Mega's card is read against its own artwork, by the name the HUD gives it", () => {
  expect(DECODED.get('pm150.fMEGA_Y.icon.png')?.species).toBe('Mega Mewtwo Y');
  expect(DECODED.get('pm382.fPRIMAL.icon.png')?.species).toBe('Primal Kyogre');
});

test('a silhouette packed for another grid is refused rather than laid over the wrong cells', () => {
  expect(() => decodeSilhouettes({ 'pm1.icon.png': ['Bulbasaur', btoa('short')] })).toThrow(
    'pm1.icon.png packs into 5 bytes, not 288',
  );
});

// Two batches and a part, each batch's downloads finishing in the reverse of their order, so that a result in
// download-completion order, or batches that did not wait for one another, would show.
test('each form is outlined in the game master order, `FETCH_BATCH` at a time, and one that cannot be had is left out', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});

  const count = FETCH_BATCH * 2 + 3;
  const icons = Array.from({ length: count }, (_, at) => `pm${count - at}.icon.png`);
  const data = {
    forms: icons.map((icon, at) => ({ icon, species: `Species ${at}` })),
    megas: [],
    species: [],
  } as unknown as GameData;
  const bytes = readFileSync(new URL(`${ICONS[0]}`, FIXTURES));
  const missing = icons[1];
  const undecodable = icons[2];
  const started: string[] = [];
  let running = 0;
  let most = 0;

  const download: Download = async (file, url, decode) => {
    expect(url).toBe(ICON_BASE + file);
    started.push(file);
    running++;
    most = Math.max(most, running);

    await new Promise((resolve) => setTimeout(resolve, FETCH_BATCH - ((started.length - 1) % FETCH_BATCH)));

    running--;

    if (file === missing) {
      throw new Error(`${url}: 404 Not Found`);
    }

    return decode(file === undecodable ? new Uint8Array(4) : bytes);
  };

  const read = await silhouettesFor(data, download);

  expect(most).toBe(FETCH_BATCH);
  expect(started).toStrictEqual(icons);
  expect([...read.keys()]).toStrictEqual(icons.filter((icon) => icon !== missing && icon !== undecodable));
  expect(read.get(icons[0] ?? '')?.species).toBe('Species 0');
  expect(console.error).toHaveBeenCalledTimes(2);
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('404 Not Found; its forms are left out'));
});

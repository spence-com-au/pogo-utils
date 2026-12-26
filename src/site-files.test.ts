/**
 * Each of the site's three files handed to the buttons that take the other two, through what reads a file at each: the
 * answer names the button that does take it, in words that hold on Android too, and any other file is still told what
 * was wrong with it.
 */

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { parseBackup, writeBackup } from './backup.js';
import { said } from './errors.js';
import { textRows } from './inventory-read.js';
import { readWalk } from './pokedex/walk.js';
import type { SiteFile } from './site-files.js';
import { fixture } from './testing/fixture.mts';
import { installFakeStorage } from './testing/storage.js';

vi.mock('./core/browser/fetch.js', () => ({ gameData: () => Promise.resolve({ forms: [] }) }));

const EXPORT = new TextDecoder().decode(fixture(new URL('./tools/inventory/fixtures/snapshot.json', import.meta.url)));
const SPECIES = JSON.stringify({ dex: 52, forms: [{ form: null, caught: true, shiny: true }] });

/** What a button says of a file it reads in `read`, which throws where it refuses one. */
const refusal = (read: (text: string) => unknown) => async (text: string) => {
  try {
    read(text);
  } catch (error) {
    return said(error);
  }

  throw new Error('the file was taken');
};

/** What each button says of a file it refuses, by the file it takes. */
const SAYS: Record<SiteFile, (text: string) => Promise<string>> = {
  backup: refusal(parseBackup),
  walk: refusal(readWalk),
  export: async (text) => {
    const read = await textRows(text);

    return 'reason' in read ? read.reason : 'the file was taken';
  },
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  installFakeStorage().setItem('pogo-utils:events:hidden-types', '["raid-hour"]');
  vi.stubGlobal('indexedDB', new IDBFactory());
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const TO_PHONE = 'it is PGSharp’s export. Open it with 📱 in the top bar.';
const TO_SETTINGS = 'it is a backup of this site. Import it with ⚙️ in the top bar.';
const TO_POKEDEX = 'it is a pokedex.jsonl. Import it on the Pokédex page, under Shiny.';
const TAKES = 'Import takes the pokedex.jsonl this site’s command-line tool makes.';

test('an export is sent to the phone panel', async () => {
  expect(await SAYS.backup(EXPORT)).toBe(TO_PHONE);
  expect(await SAYS.walk(EXPORT)).toBe(`Could not import that file: ${TO_PHONE} ${TAKES}`);

  // As PGSharp writes it, on one line.
  expect(await SAYS.walk(JSON.stringify(JSON.parse(EXPORT)))).toBe(`Could not import that file: ${TO_PHONE} ${TAKES}`);
});

/** The panel there has no button that opens a file, only the one that chooses a folder. */
test('an export is sent to the phone panel’s folder on Android', async () => {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 10; K)', maxTouchPoints: 5 });
  vi.stubGlobal('showDirectoryPicker', () => {});

  expect(await SAYS.backup(EXPORT)).toBe('it is PGSharp’s export. Choose the folder it is in with 📱 in the top bar.');
});

test('a site backup is sent to Settings, whichever version it is', async () => {
  const first = JSON.stringify({ 'version': 1, 'pogo-utils:events:hidden-types': ['raid-hour'] });

  for (const backup of [await writeBackup(), first]) {
    expect(await SAYS.export(backup)).toBe(`could not read the export: ${TO_SETTINGS}`);
    expect(await SAYS.walk(backup)).toBe(`Could not import that file: ${TO_SETTINGS} ${TAKES}`);
  }
});

test('a Pokédex walk’s record is sent to the Pokédex, whether of one species or several', async () => {
  for (const walk of [SPECIES, `${SPECIES}\n${SPECIES}\n`]) {
    expect(await SAYS.backup(walk)).toBe(TO_POKEDEX);
    expect(await SAYS.export(walk)).toBe(`could not read the export: ${TO_POKEDEX}`);
  }
});

test('a file each button takes is never sent back to it, however damaged', async () => {
  expect(await SAYS.backup('{"namespace":"pogo-utils"}')).toBe('it is not a backup file');
  expect(await SAYS.export('{"pokemons":[{}],"tags":[]}')).toMatch('it is not a PGSStats.json this site knows.');
  expect(await SAYS.walk(`${SPECIES}\n${SPECIES.slice(0, 20)}`)).toBe('Line 2 does not read as a species.');
});

test('a file that is none of them is told so, and the Pokédex says which one Import takes', async () => {
  for (const text of ['hello there', '{"a":1}', '[]', 'null', '']) {
    expect(await SAYS.backup(text), text).toBe('it is not a backup file');
    expect(await SAYS.export(text), text).toMatch(/^could not read the export: it is (damaged|not a PGSStats)/);
    expect(await SAYS.walk(text), text).toMatch(/ species(\.| in it\.) Import takes the pokedex\.jsonl .* makes\.$/);
  }
});

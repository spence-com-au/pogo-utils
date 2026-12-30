/** What the reader is told of an export that cannot be read, and what the console is, on the page's own parser. */

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Phone } from './core/browser/webusb.js';
import { phoneRows, textRows } from './inventory-read.js';

const mocks = vi.hoisted(() => ({ gameData: vi.fn() }));

vi.mock('./core/browser/fetch.js', () => ({ gameData: mocks.gameData }));

// Every page reads the export kept from an earlier visit, so none of what reads one can load what only Search uses.
vi.mock('@rapideditor/country-coder', () => {
  throw new Error('reading an export loaded the borders');
});

const EXPORT = JSON.stringify({ account: { name: 'AshK' }, pokemons: [], tags: [] });

let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.gameData.mockResolvedValue({ forms: [] });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('an export that parses gives its trainer and the searches saved in the game', async () => {
  // Field 2, a search, holding field 1, `Big`, and field 2, `xxl`.
  const account = {
    name: 'AshK',
    playerPreferences: { searchFilterPreferenceBase64: btoa('\x12\n\n\x03Big\x12\x03xxl') },
  };

  expect(await textRows(EXPORT)).toMatchObject({ rows: [], trainer: { name: 'AshK' }, text: EXPORT });
  expect(await textRows(JSON.stringify({ ...JSON.parse(EXPORT), account }))).toMatchObject({
    trainer: { name: 'AshK' },
    gameFavourites: [{ name: 'Big', query: 'xxl' }],
  });
  expect(errors).not.toHaveBeenCalled();
});

test.each([
  ['text', 'hello there', 'it is damaged or cut short.', 'Unexpected token'],
  ['an empty file', '', 'it is damaged or cut short.', 'Unexpected end of JSON input'],
  ['an export cut short', EXPORT.slice(0, 40), 'it is damaged or cut short.', 'JSON'],
  ['other JSON', '{"a":1}', 'it is not a PGSStats.json this site knows.', '$.pokemons: expected array'],
])('%s is told in plain words, and the console what broke', async (_, text, reason, why) => {
  expect(await textRows(text)).toStrictEqual({ reason: `could not read the export: ${reason}`, corrupt: true });
  expect(errors).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(why));
});

test.each([new TypeError('Failed to fetch'), new SyntaxError('Unexpected end of JSON input')])(
  'a game master that cannot be read is not blamed on the export: %s',
  async (error) => {
    mocks.gameData.mockRejectedValue(error);

    await expect(textRows(EXPORT)).rejects.toBe(error);
    expect(errors).not.toHaveBeenCalled();
  },
);

/** A phone whose MediaStore cannot be asked, with the export at `path`, and the commands it has run. */
function phone(serial: string, path: string) {
  const ran: string[] = [];

  const answers: Record<string, string> = {
    find: `${path}\n`,
    stat: `1795785573 ${path}\n`,
    cat: EXPORT,
  };

  const transport = {
    shell: async ([command = '', ...args]: readonly string[]) => {
      ran.push(command);

      if (command === 'content') {
        throw new Error('content: inaccessible or not found');
      }

      // `stat` prints nothing for a file that is not there.
      const missing = command === 'stat' && !args.includes(`'${path}'`);

      return new TextEncoder().encode(missing ? '' : answers[command]);
    },
  };

  return { ran, phone: { serial, transport } as Phone };
}

test('where a search of the storage found the export is kept for that phone, until it is gone', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());

  /** The commands a read of the export at `path` takes on the phone with this `serial`. */
  const read = async (serial: string, path: string) => {
    const { ran, phone: held } = phone(serial, path);

    expect(await phoneRows(held)).toMatchObject({ trainer: { name: 'AshK' } });

    return ran;
  };

  const searched = ['content', 'find', 'stat', 'cat'];

  expect(await read('A', '/sdcard/one/PGSStats.json')).toEqual(searched);
  expect(await read('A', '/sdcard/one/PGSStats.json')).toEqual(['stat', 'cat']);
  expect(await read('B', '/sdcard/one/PGSStats.json')).toEqual(searched);

  expect(await read('A', '/sdcard/two/PGSStats.json')).toEqual(['stat', ...searched]);
  expect(await read('A', '/sdcard/two/PGSStats.json')).toEqual(['stat', 'cat']);
});

test('a browser that keeps nothing still finds the export, by a search each time', async () => {
  vi.stubGlobal('indexedDB', {
    open() {
      throw new DOMException('no storage here', 'SecurityError');
    },
  });

  for (const serial of ['A', 'A']) {
    const { ran, phone: held } = phone(serial, '/sdcard/one/PGSStats.json');

    expect(await phoneRows(held)).toMatchObject({ trainer: { name: 'AshK' } });
    expect(ran).toEqual(['content', 'find', 'stat', 'cat']);
  }
});

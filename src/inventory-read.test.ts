/** What the reader is told of an export that cannot be read, and what the console is, on the page's own parser. */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { textRows } from './inventory-read.js';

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

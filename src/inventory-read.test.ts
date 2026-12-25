/** What the reader is told of an export that cannot be read, and what the console is, on the page's own parser. */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { textRows } from './inventory-read.js';

const mocks = vi.hoisted(() => ({ gameData: vi.fn() }));

vi.mock('./core/browser/fetch.js', () => ({ gameData: mocks.gameData }));

const EXPORT = JSON.stringify({ account: { name: 'AshK' }, pokemons: [], tags: [] });

let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.gameData.mockResolvedValue({ forms: [] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

test('an export that parses gives its trainer', async () => {
  expect(await textRows(EXPORT)).toMatchObject({ rows: [], trainer: { name: 'AshK' }, text: EXPORT });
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

    expect(await textRows(EXPORT)).toStrictEqual({
      reason: `could not read the inventory: ${error.message}`,
      corrupt: false,
    });
  },
);

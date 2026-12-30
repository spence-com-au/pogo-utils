/** The rule as `pnpm lint` runs it, through the repository's own `eslint.config.ts`. */

import { ESLint } from 'eslint';
import { expect, test } from 'vitest';

const eslint = new ESLint();

/** What the rule says of a file holding the text, by the message and the text it points at. */
async function reported(text: string, filePath = 'src/tools/inventory/snapshot.test.mts') {
  const [result] = await eslint.lintText(text, { filePath });
  const lines = text.split('\n');

  return result?.messages
    .filter(({ ruleId }) => ruleId === 'local/personally-identifiable-information')
    .map(({ messageId, line, column, endColumn }) => [
      messageId,
      lines[line - 1]?.slice(column - 1, (endColumn ?? 0) - 1),
    ]);
}

// Put together here, or the rule would report this file.
const ID = '4821'.repeat(5).slice(0, 19);
const MILLISECONDS = `1${'482'.repeat(4)}`;
const WRITTEN = `2026-12-04 10:15:${'4'.repeat(2)}`;

test.each([
  ['a string', `export const id = '${ID}';`],
  ['a string, on a line of its own', `export const text = 'id,cp\\n${ID},1234';`],
  ['a longer string', `export const text = '{"id":${ID},"cp":1234}';`],
  ['a template', `export const text = (cp: number) => \`{"id":"${ID}","cp":\${cp}}\`;`],
  ['a comment', `/** A Pokémon, ${ID}. */\nexport const cp = 1234;`],
])('an ID is reported in %s', async (_, text) => {
  expect(await reported(text)).toEqual([['id', ID]]);
});

test('a number is read past its separators and its sign, and to the end of 64 bits', async () => {
  const separated = ID.replace(/\B(?=(\d{3})+$)/g, '_');

  expect(await reported(`export const cells = [-${ID}n, ${separated}n];`)).toEqual([
    ['id', `${ID}n`],
    ['id', `${separated}n`],
  ]);
  expect(await reported(`export const ids = ['${ID.slice(0, 16)}', '${ID}8'];`)).toHaveLength(2);
});

test('a short run of one digit does not make a number made up, nor do zeros at its end', async () => {
  const ids = [
    `4821${'0'.repeat(3)}482148214821`,
    `4821${'5'.repeat(4)}48214821482`,
    `${ID.slice(0, 10)}${'0'.repeat(8)}1`,
  ];

  expect(await reported(`export const ids = ${JSON.stringify(ids)};`)).toEqual(ids.map((id) => ['id', id]));
});

test('a time is reported in milliseconds, and as the export writes when it was made', async () => {
  const separated = MILLISECONDS.replace(/\B(?=(\d{3})+$)/g, '_');

  expect(await reported(`export const times = [${MILLISECONDS}, ${separated}];`)).toEqual([
    ['milliseconds', MILLISECONDS],
    ['milliseconds', separated],
  ]);
  expect(await reported(`// Written at \`${WRITTEN} AEDT\`.\nexport const cp = 1234;`)).toEqual([['written', WRITTEN]]);
});

test("a fixture's JSON is read as well", async () => {
  const text = `{ "id": "${ID}", "creationTimeMs": ${MILLISECONDS} }`;

  expect(await reported(text, 'src/tools/inventory/fixtures/snapshot.json')).toEqual([
    ['id', ID],
    ['milliseconds', MILLISECONDS],
  ]);
});

test('a value that is plainly made up is let be, and so is one of another shape', async () => {
  const text = `
    // 2026-12-04 10:15:00 AEDT, and an event's 2026-12-31T23:59:59.
    export const values = [
      '3000000000000000001', '999999999999999999', 1234567890123456789n, 1_600_000_000_123, ${MILLISECONDS.slice(0, 10)}000,
      '${ID.slice(0, 15)}', '${ID}482', 'a${ID}', '${ID}a', '0x${ID}', 0.${ID.slice(0, 16)},
    ];`;

  expect(await reported(text)).toEqual([]);
});

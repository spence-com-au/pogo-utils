import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { changesOf, itemised, vendText } from './vended-file.mts';

let file: string;

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'vended-file-'));
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});

  file = join(dir, 'vended.json');
  onTestFinished(() => rmSync(dir, { recursive: true }));
  onTestFinished(() => log.mockRestore());
});

const names = (was: string[], is: string[]) =>
  changesOf('name', new Map(was.map((name) => [name, null])), new Map(is.map((name) => [name, null])));

test('a file the vend changes is reported with what it gained and lost', () => {
  writeFileSync(file, '["a","b"]');
  vendText(file, '["b","c"]', '2 names', names);

  expect(readFileSync(file, 'utf8')).toBe('["b","c"]');
  expect(console.log).toHaveBeenCalledExactlyOnceWith(`${file}: changed, 2 names\n  added name: c\n  removed name: a`);
});

test('a file the vend leaves as it was is unchanged, and not compared', () => {
  const compare = vi.fn(() => []);

  writeFileSync(file, '["a"]');
  vendText(file, '["a"]', '1 name', compare);

  expect(console.log).toHaveBeenCalledExactlyOnceWith(`${file}: unchanged, 1 name`);
  expect(compare).not.toHaveBeenCalled();
});

test('a file that was not there has changed, with nothing to compare it with', () => {
  vendText(file, '["a"]', '1 name', names);

  expect(readFileSync(file, 'utf8')).toBe('["a"]');
  expect(console.log).toHaveBeenCalledExactlyOnceWith(`${file}: changed, 1 name`);
});

test.each([
  ['conflict markers', '<<<<<<< HEAD\n["a"]\n'],
  ['another layout', '{"names":["a"]}'],
])('a file left with %s is vended all the same', (_, before) => {
  writeFileSync(file, before);
  vendText(file, '["a"]', '1 name', names);

  expect(readFileSync(file, 'utf8')).toBe('["a"]');
  expect(console.log).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/: changed, 1 name\n {2}not compared with what it held: \S.*$/),
  );
});

test('an entry that changed is named with each field that did', () => {
  const was: Record<string, unknown> = {
    attack: 166,
    icon: null,
    moves: [{ name: 'Ember' }, { name: 'Wing Attack' }],
    buffs: { chance: 0.1, ownAttack: 1 },
    heights: [1, 2],
    species: 'Charizard',
  };
  const is: Record<string, unknown> = {
    ...was,
    attack: 170,
    icon: 'pm6.icon.png',
    moves: [{ name: 'Blast Burn' }, { name: 'Wing Attack' }],
    buffs: { chance: 0.2, ownAttack: 1 },
    heights: [1, 3],
    shiny: true,
  };

  expect(
    changesOf('form', new Map([['6', was]]), new Map([['6', is]]), (dex, { species }) => `${species} ${dex}`),
  ).toEqual([
    'changed form: Charizard 6, attack 166 → 170, icon none → pm6.icon.png, moves +Blast Burn -Ember, ' +
      'buffs (chance 0.1 → 0.2), heights, shiny none → true',
  ]);
});

test('only the first 20 of one kind are named, and the rest counted', () => {
  const items = Array.from({ length: 23 }, (_, index) => `${index}`);

  expect(itemised('added', items.slice(0, 20))).toHaveLength(20);
  expect(itemised('added', items)).toHaveLength(21);
  expect(itemised('added', items).at(-1)).toBe('added: and 3 more');
});

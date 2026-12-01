/** Which tab the Integrations page opens on, from its link and the tab last picked. */

import { beforeEach, expect, test } from 'vitest';

import { storeTool, TOOL_KEY, toolOf } from './integration-tools.js';
import { installFakeStorage, type FakeStorage } from './testing/storage.js';

let storage: FakeStorage;

beforeEach(() => {
  storage = installFakeStorage();
});

test('before the first pick only a link naming a tool opens a tab', () => {
  expect(toolOf('')).toBeNull();
  expect(toolOf('tab=nope')).toBeNull();
  expect(toolOf('tab=pgsharp')).toBe('pgsharp');
});

test('the tab last picked opens unless the link names another, which is not kept', () => {
  storeTool('livepokemap');

  expect(toolOf('tab=pgsharp')).toBe('pgsharp');
  expect(toolOf('')).toBe('livepokemap');
  expect(toolOf('tab=nope')).toBe('livepokemap');
});

test('a stored tab that is not here, and storage that will not answer, both open none', () => {
  storage.setItem(TOOL_KEY, '"nope"');
  expect(toolOf('')).toBeNull();

  storeTool('pgsharp');
  storage.throws = true;
  expect(() => storeTool('livepokemap')).not.toThrow();
  expect(toolOf('')).toBeNull();
  expect(toolOf('tab=pgsharp')).toBe('pgsharp');
});

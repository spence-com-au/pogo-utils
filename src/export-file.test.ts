/**
 * The export file's own branches: the folder picker's dismissal told from a failure, the export found in a folder or
 * not, the kept folder read back only when it is one, and a storage refusal answered rather than thrown. Where the
 * folder is kept is stood in for by a map that holds each value as it is given, since a folder handle is no value
 * fake-indexeddb can hold, and `FileSystemHandle` is a browser's own.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { exportIn, keepFolder, keptFolder, pickFolder, type Picked } from './export-file.js';
import { PGSTATS } from './tools/inventory/pgstats.mts';

const mocks = vi.hoisted(() => ({ inStore: vi.fn() }));

vi.mock('./indexed-db.js', () => ({ inStore: mocks.inStore }));

class FakeHandle {
  readonly kind: 'directory' | 'file';

  constructor(kind: 'directory' | 'file') {
    this.kind = kind;
  }
}

const folder = () => new FakeHandle('directory') as unknown as FileSystemDirectoryHandle;
const domError = (name: string) => new DOMException('refused', name);

/** A store holding what it is given by reference, answering a request as IndexedDB would. */
function stored(kept: Map<string, unknown>) {
  mocks.inStore.mockImplementation(
    async (_database, _store, _mode, act) =>
      act({
        get: (key: string) => ({ result: kept.get(key) }),
        put: (value: unknown, key: string) => ({ result: kept.set(key, value) && key }),
        delete: (key: string) => ({ result: kept.delete(key) && undefined }),
      }).result,
  );
}

beforeEach(() => {
  vi.stubGlobal('FileSystemHandle', FakeHandle);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  mocks.inStore.mockReset();
});

test('a dismissed folder picker answers null, and any other failure is thrown', async () => {
  const showDirectoryPicker = vi.fn();
  vi.stubGlobal('showDirectoryPicker', showDirectoryPicker);

  const picked = folder();
  showDirectoryPicker.mockResolvedValueOnce(picked);
  expect(await pickFolder()).toBe(picked);
  expect(showDirectoryPicker).toHaveBeenCalledWith({ mode: 'read', startIn: 'downloads' });

  showDirectoryPicker.mockRejectedValueOnce(domError('AbortError'));
  expect(await pickFolder()).toBeNull();

  showDirectoryPicker.mockRejectedValueOnce(domError('SecurityError'));
  await expect(pickFolder()).rejects.toThrow('refused');

  showDirectoryPicker.mockRejectedValueOnce(new Error('AbortError'));
  await expect(pickFolder()).rejects.toThrow('AbortError');
});

test('the export in a folder is its file now, null where the folder has none, and a failure is thrown', async () => {
  const file = new File(['{}'], PGSTATS);
  const getFileHandle = vi.fn().mockResolvedValue({ getFile: async () => file });

  expect(await exportIn({ getFileHandle } as unknown as FileSystemDirectoryHandle)).toBe(file);
  expect(getFileHandle).toHaveBeenCalledWith(PGSTATS);

  getFileHandle.mockRejectedValueOnce(domError('NotFoundError'));
  expect(await exportIn({ getFileHandle } as unknown as FileSystemDirectoryHandle)).toBeNull();

  getFileHandle.mockRejectedValueOnce(domError('NotAllowedError'));
  await expect(exportIn({ getFileHandle } as unknown as FileSystemDirectoryHandle)).rejects.toThrow('refused');
});

test('a kept folder is read back, and replaced or dropped by the next keep', async () => {
  const kept = new Map<string, unknown>();
  stored(kept);

  expect(await keptFolder()).toBeNull();

  const picked: Picked = { folder: folder(), modified: 5 };
  await keepFolder(picked);
  expect(await keptFolder()).toBe(picked);

  await keepFolder(null);
  expect(kept.size).toBe(0);
  expect(await keptFolder()).toBeNull();
});

test('a stored value that is not a picked folder is not read', async () => {
  const kept = new Map<string, unknown>();
  stored(kept);

  for (const value of [
    'folder',
    { folder: folder() },
    { folder: folder(), modified: '5' },
    { folder: { kind: 'directory' }, modified: 5 },
    { folder: new FakeHandle('file'), modified: 5 },
  ]) {
    kept.set('latest', value);
    expect(await keptFolder()).toBeNull();
  }
});

test('a storage failure reads as no kept folder, and a failed keep is told on the console and not thrown', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.inStore.mockRejectedValue(new Error('storage is blocked'));

  expect(await keptFolder()).toBeNull();
  await expect(keepFolder({ folder: folder(), modified: 1 })).resolves.toBeUndefined();
  await expect(keepFolder(null)).resolves.toBeUndefined();

  expect(error).toHaveBeenCalledTimes(2);
  expect(error.mock.calls[0]?.[0]).toContain('storage is blocked');
});

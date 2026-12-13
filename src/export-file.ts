/**
 * The copy of PGSharp's export the reader picked, kept so a later visit reads it again without its being picked again.
 * Only on Android, where PGSharp runs and so writes the file anew with each export: a copy on a computer stays as it
 * was copied, so keeping it would only read the same file again. What is kept is a file handle, which Chrome's own file
 * picker hands out on Android from Chrome 132. Elsewhere, and in a browser without that picker, the Open button stays
 * the plain file input, and a file opened is read the once.
 *
 * The handle is kept in IndexedDB with when the file last changed, so a visit that finds it unchanged reads nothing.
 * Its database is outside the namespace a site backup carries: a handle points at a file on this device, so it means
 * nothing in another browser, and it is not JSON.
 *
 * A handle is read only while the browser allows it. Chrome allows it for the visit the file was picked in and asks
 * again on a later one, unless the reader chose to allow it on every visit. Only a press can ask, so a visit that finds
 * it not allowed reads nothing until Refresh.
 */

import { said } from './errors.js';
import { inStore } from './indexed-db.js';
import { currentPlatform } from './platform.js';
import { LOCAL_PREFIX } from './storage-namespace.js';

/** What `lib.dom` leaves out of a file handle, the permission methods being Chromium's alone. */
interface Permissions {
  queryPermission(options: { mode: 'read' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'read' }): Promise<PermissionState>;
}

/** What `lib.dom` leaves out of the window, for the same reason. */
interface Picker {
  showOpenFilePicker(options: {
    types: { description: string; accept: Record<string, string[]> }[];
    startIn: 'downloads';
  }): Promise<FileSystemFileHandle[]>;
}

/** The picked file, and its `lastModified` when it was last read. */
export interface Picked {
  handle: FileSystemFileHandle;
  modified: number;
}

const DATABASE = `${LOCAL_PREFIX}export-file`;
const STORE = 'picked';
const LATEST = 'latest';

/** Whether a picked file is kept to read again: on Android, where PGSharp updates it, in a browser that keeps one. */
export const canKeep = () => currentPlatform() === 'android' && 'showOpenFilePicker' in globalThis;

/**
 * Opens the browser's own picker for one JSON file, from a press, answering the file picked or null where the picker
 * was dismissed. Android may list every file whatever the filter says.
 */
export async function pickFile(): Promise<FileSystemFileHandle | null> {
  try {
    const [handle] = await (globalThis as unknown as Picker).showOpenFilePicker({
      types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
      startIn: 'downloads',
    });

    return handle ?? null;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return null;
    }

    throw error;
  }
}

/**
 * Whether `handle` may be read now. Where the browser would ask first, it asks only where `ask` is set, which wants a
 * press: a request without one is refused.
 */
export async function allowed(handle: FileSystemFileHandle, ask: boolean): Promise<boolean> {
  const permissions = handle as FileSystemFileHandle & Permissions;

  if ((await permissions.queryPermission({ mode: 'read' })) === 'granted') {
    return true;
  }

  return ask && (await permissions.requestPermission({ mode: 'read' })) === 'granted';
}

const isPicked = (value: unknown): value is Picked =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Picked).modified === 'number' &&
  (value as Picked).handle instanceof FileSystemHandle &&
  (value as Picked).handle.kind === 'file';

/** The kept file, or null where none is kept or the browser refused storage. */
export async function keptFile(): Promise<Picked | null> {
  let value: unknown;

  try {
    value = await inStore(DATABASE, STORE, 'readonly', (store) => store.get(LATEST));
  } catch {
    return null;
  }

  return isPicked(value) ? value : null;
}

/** Keeps `picked` for the next visit, or drops what is kept where it is null. A refusal is told on the console. */
export function keepFile(picked: Picked | null): Promise<void> {
  return inStore(DATABASE, STORE, 'readwrite', (store): IDBRequest =>
    picked === null ? store.delete(LATEST) : store.put(picked, LATEST),
  ).then(
    () => undefined,
    (error: unknown) => console.error(`${DATABASE}: ${said(error)} — the next visit will not read this file`),
  );
}

/**
 * The folder PGSharp writes its export to, which the reader picked, kept so a later visit reads the export in it again
 * without its being picked again. Only on Android, where PGSharp runs and so writes the file anew with each export: a
 * copy on a computer stays as it was copied, so keeping it would only read the same file again. What is kept is a
 * folder handle, which Chrome's own folder picker hands out on Android from Chrome 132. Elsewhere, and in a browser
 * without that picker, the Open button stays the plain file input, and a file opened is read the once.
 *
 * The folder rather than the file: PGSharp writes each export as a new file in place of the last, and a handle to the
 * file picked can no longer read it once it has, even within the visit it was picked in. So the export is found in the
 * folder by its name at each read, whichever file it is now.
 *
 * The handle is kept in IndexedDB with when the export last changed, so a visit that finds it unchanged reads nothing.
 * Its database is outside the namespace a site backup carries: a handle points at a folder on this device, so it means
 * nothing in another browser, and it is not JSON. A file handle kept there before is not read, and the next pick
 * replaces it.
 *
 * A handle is read only while the browser allows it. Chrome allows it until every tab of the site has closed and asks
 * again on the next visit: on Android its prompt offers no way to allow it on every visit. Nor does adding the site to
 * the home screen keep it there, going by Chromium's source as of December 2026: it gives an installed app lasting
 * access on a computer alone, and on Android its `OriginHasExtendedPermission` answers false until crbug.com/40101963
 * is done. Only a press can ask, so a visit that finds it not allowed reads nothing until one, on the read bar or on
 * Refresh in the phone panel.
 */

import { said } from './errors.js';
import { inStore } from './indexed-db.js';
import { currentPlatform } from './platform.js';
import { LOCAL_PREFIX } from './storage-namespace.js';
import { PGSTATS } from './tools/inventory/pgstats.mts';

/** What `lib.dom` leaves out of a handle, the permission methods being Chromium's alone. */
interface Permissions {
  queryPermission(options: { mode: 'read' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'read' }): Promise<PermissionState>;
}

/** What `lib.dom` leaves out of the window, for the same reason. */
interface Picker {
  showDirectoryPicker(options: { mode: 'read'; startIn: 'downloads' }): Promise<FileSystemDirectoryHandle>;
}

/** The picked folder, and the export's `lastModified` when it was last read. */
export interface Picked {
  folder: FileSystemDirectoryHandle;
  modified: number;
}

const DATABASE = `${LOCAL_PREFIX}export-file`;
const STORE = 'picked';
const LATEST = 'latest';

/** Whether a picked folder is kept to read again: on Android, where PGSharp updates it, in a browser that keeps one. */
export const canKeep = () => currentPlatform() === 'android' && 'showDirectoryPicker' in globalThis;

/** Opens the browser's own folder picker, from a press, answering the folder picked or null where it was dismissed. */
export async function pickFolder(): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await (globalThis as unknown as Picker).showDirectoryPicker({ mode: 'read', startIn: 'downloads' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return null;
    }

    throw error;
  }
}

/** The export in `folder` as it is now, or null where the folder has none. */
export async function exportIn(folder: FileSystemDirectoryHandle): Promise<File | null> {
  let handle: FileSystemFileHandle;

  try {
    handle = await folder.getFileHandle(PGSTATS);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') {
      return null;
    }

    throw error;
  }

  return handle.getFile();
}

/**
 * Whether `handle` may be read now. Where the browser would ask first, it asks only where `ask` is set, which wants a
 * press: a request without one is refused.
 */
export async function allowed(handle: FileSystemHandle, ask: boolean): Promise<boolean> {
  const permissions = handle as FileSystemHandle & Permissions;

  if ((await permissions.queryPermission({ mode: 'read' })) === 'granted') {
    return true;
  }

  return ask && (await permissions.requestPermission({ mode: 'read' })) === 'granted';
}

const isPicked = (value: unknown): value is Picked =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Picked).modified === 'number' &&
  (value as Picked).folder instanceof FileSystemHandle &&
  (value as Picked).folder.kind === 'directory';

/** The kept folder, or null where none is kept or the browser refused storage. */
export async function keptFolder(): Promise<Picked | null> {
  let value: unknown;

  try {
    value = await inStore(DATABASE, STORE, 'readonly', (store) => store.get(LATEST));
  } catch {
    return null;
  }

  return isPicked(value) ? value : null;
}

/** Keeps `picked` for the next visit, or drops what is kept where it is null. A refusal is told on the console. */
export function keepFolder(picked: Picked | null): Promise<void> {
  return inStore(DATABASE, STORE, 'readwrite', (store): IDBRequest =>
    picked === null ? store.delete(LATEST) : store.put(picked, LATEST),
  ).then(
    () => undefined,
    (error: unknown) => console.error(`${DATABASE}: ${said(error)} — the next visit will not read this folder`),
  );
}

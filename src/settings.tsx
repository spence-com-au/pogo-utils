/**
 * The settings control at the end of the top bar, after the notifications and the phone, on every tab: a gear that
 * opens a panel for what belongs to the browser rather than to any one page. So far that is the site backup of
 * everything this app keeps in `localStorage` and IndexedDB — export it as a file, or import one back. The phone held
 * over WebUSB has a control of its own in the bar, in `phone.tsx`.
 */

import { useEffect, useRef, useState } from 'preact/hooks';

import { POKEMON } from './backup-names.js';
import { backupName, restoreBackup, writeBackup } from './backup.js';
import { download } from './dom.js';
import { said, storageRefusal } from './errors.js';
import { eventStore } from './event-store.js';
import { inventoryStore } from './inventory-store.js';
import { JsonFileButton } from './json-file-button.js';
import { MayDelete } from './may-delete.js';
import { behindPanel, useDismiss } from './popover.js';
import { announceImport } from './saved-elsewhere.js';

const LIST = new Intl.ListFormat('en-AU', { type: 'conjunction' });

export function Settings() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  /**
   * What the last import or failed export had to say, and whether it failed, or null with nothing to say. A line of its
   * own rather than a toast, since a refusal is the one thing here a reader may need to read twice and act on.
   */
  const [status, setStatus] = useState<{ message: string; failed?: boolean } | null>(null);

  /**
   * Whether an import is waiting on another tab that has a database open. Only then does Import look busy: one that is
   * not blocked finishes before a reader could see it, so it draws nothing new.
   */
  const [waiting, setWaiting] = useState(false);

  useDismiss(open, () => setOpen(false), root);

  // What was said goes with the panel, unless an import is waiting for the reader to close another tab. Not in the
  // callback above, since `useDismiss` keeps the one from the draw the panel opened in, before any import could wait.
  useEffect(() => {
    if (!open && !waiting) {
      setStatus(null);
    }
  }, [open]);

  /**
   * Hand what is saved over as a file. A storage failure is reported rather than swallowed: `writeBackup` lets
   * one through for exactly this reason, a download that quietly did not happen being worse than one that says why. A
   * download that did happen says nothing, the browser showing it already, and clears what an earlier attempt said.
   */
  async function exportPrefs() {
    try {
      download(await writeBackup(), backupName(new Date()), 'application/json');
      setStatus(null);
    } catch (e) {
      setStatus({ message: storageRefusal(e) ?? `Could not save a backup: ${said(e)}`, failed: true });
    }
  }

  /**
   * Read a site backup back, over whatever is stored now. Keys the file omits are left alone, so a faithful restore is
   * one into a cleared browser, which is the browser's own site data: an import writes through whatever keys it holds,
   * and nothing in the app clears them all.
   *
   * A database another tab has open holds the restore until that tab lets it go, which cannot be hurried from here, so
   * the reader is told what to close.
   */
  async function importPrefs(file: File) {
    try {
      const names = await restoreBackup(
        await file.text(),
        (brought) => {
          eventStore.restored();
          void inventoryStore.restored(brought.includes(POKEMON));
          announceImport();
        },
        () => {
          setWaiting(true);
          setStatus({
            message: 'Another tab of this site is using its saved data. Close it and the import will finish.',
          });
        },
      );

      setStatus({
        message:
          names === null
            ? 'That backup has nothing saved, so nothing changed.'
            : `Restored your ${LIST.format(names)}.`,
      });
    } catch (e) {
      setStatus({ message: storageRefusal(e) ?? `Could not restore that file: ${said(e)}`, failed: true });
    } finally {
      setWaiting(false);
    }
  }

  return (
    <div class="menu settings" ref={root}>
      <button
        type="button"
        class="menu-toggle"
        aria-expanded={open}
        aria-controls="settings-panel"
        aria-label="Settings"
        title="Settings"
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true">⚙️</span>
      </button>

      {open && <div {...behindPanel(() => setOpen(false))} />}
      <div class="menu-panel" id="settings-panel" hidden={!open}>
        <div class="menu-head">
          <span>Settings</span>
        </div>

        <section class="menu-section" aria-labelledby="settings-backup">
          <h2 id="settings-backup">Backup</h2>
          <p class="menu-note">
            Save this site’s data as a file, or restore one. Restoring replaces what is saved here and cannot be undone.
          </p>
          <MayDelete what="what the site saved" button="Export" class="menu-note" />

          <div class="menu-actions">
            <button type="button" title="Download everything saved as a file" onClick={() => void exportPrefs()}>
              Export
            </button>
            <JsonFileButton
              title="Restore a saved file, replacing only what it holds"
              disabled={waiting}
              onFile={(file) => void importPrefs(file)}
            >
              {waiting ? 'Waiting…' : 'Import'}
            </JsonFileButton>
          </div>

          {/*
           * Present from the first render even with nothing to say: `hidden` takes an element out of the accessibility
           * tree, so a live region that arrives with its first message reads as a region appearing rather than as one
           * whose contents changed, and the refusal goes unannounced to the reader who most needs it. Empty rather than
           * `hidden`, and `:empty` is what keeps it from costing a gap.
           */}
          <p class={status?.failed ? 'menu-status menu-failed' : 'menu-status'} aria-live="polite">
            {status?.message}
          </p>
        </section>
      </div>
    </div>
  );
}

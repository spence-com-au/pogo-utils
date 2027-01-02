/**
 * The settings control at the end of the top bar, after the notifications and the phone, on every tab: a gear that
 * opens a panel for what belongs to the browser rather than to any one page. So far that is the site backup of
 * everything this app keeps in `localStorage` and IndexedDB — export it as a file or import one back, or keep a copy in
 * the reader's Google Drive — and a link to the privacy policy. The phone held over WebUSB has a control of its own in
 * the bar, in `phone.tsx`.
 */

import { useEffect, useRef, useState } from 'preact/hooks';

import { namesIn, POKEMON } from './backup-names.js';
import { backupName, OtherVersion, parseBackup, restoreBackup, writeBackup } from './backup.js';
import { latestBuild } from './chunks.js';
import { download } from './dom.js';
import { keepUse, lastUse, type DriveUse } from './drive-used.js';
import { findCopy, loadSignIn, readCopy, saveCopy, type DriveCopy } from './drive.js';
import { said, sentence, storageRefusal } from './errors.js';
import { eventStore } from './event-store.js';
import { greyed } from './focus.js';
import { inventoryStore } from './inventory-store.js';
import { JsonFileButton } from './json-file-button.js';
import { dateFormat } from './locale.js';
import { MayDelete } from './may-delete.js';
import { behindPanel, useDismiss } from './popover.js';
import { announceImport } from './saved-elsewhere.js';

const LIST = new Intl.ListFormat('en-AU', { type: 'conjunction' });
const savedFmt = dateFormat({ day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/**
 * What a save to Drive would lose: the copy there, and the names of what it has of the reader's that this browser has
 * none of, `here` naming what it has. Null where that is nothing, and for `asked`, the copy the reader has just been
 * asked about: another device can save a newer one before they answer. One that is no backup has none to lose, and one
 * from a newer version of the site has names this page cannot tell, so they are null.
 */
async function losing(
  here: readonly string[],
  asked?: DriveCopy,
): Promise<{ copy: DriveCopy; names: string[] | null } | null> {
  const copy = await findCopy();

  if (copy === null || (copy.id === asked?.id && copy.saved.getTime() === asked.saved.getTime())) {
    return null;
  }

  const text = await readCopy(copy);

  try {
    const names = namesIn(parseBackup(text)).filter((name) => !here.includes(name));

    return names.length === 0 ? null : { copy, names };
  } catch (e) {
    return e instanceof OtherVersion ? { copy, names: null } : null;
  }
}

export function Settings() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  /**
   * What the last press had to say, and whether it failed, or null with nothing to say. A line of its own rather than a
   * toast, since a refusal is the one thing here a reader may need to read twice and act on.
   *
   * `found` is the copy in Drive that the message asks about, which the next press of Restore from Drive restores, and
   * `over` the one it asks whether to save over, which the next press of Save to Drive does. Kept with the message, so
   * that neither press does it once the reader can no longer see what it would do.
   */
  const [status, setStatus] = useState<{
    message: string;
    failed?: boolean;
    found?: DriveCopy;
    over?: DriveCopy;
  } | null>(null);

  /**
   * What is under way, its button saying so and the rest that save or restore greyed out. An import is only once it
   * waits on another tab that has a database open: one that is not blocked finishes before a reader could see it, so it
   * draws nothing new.
   */
  const [busy, setBusy] = useState<'import' | 'save' | 'restore' | null>(null);

  /** When this browser last saved to Drive or restored from it, or null where it never has. */
  const [used, setUsed] = useState<DriveUse | null>(null);

  useDismiss(open, () => setOpen(false), root);

  // What was said goes with the panel, unless something is still under way, as an import is while it waits for the
  // reader to close another tab. Not in the callback above, since `useDismiss` keeps the one from the draw the panel
  // opened in, before anything could be.
  useEffect(() => {
    if (!open && busy === null) {
      setStatus(null);
    }

    if (open) {
      // One that does not load is asked for again by the press that needs it, which says so.
      loadSignIn().catch(() => {});

      // Each time rather than once, since another tab may have saved or restored since. The later of the two stays, as
      // a press here can be done before this is read.
      void lastUse().then((kept) => setUsed((here) => (here && (!kept || kept.at < here.at) ? here : kept)));
    }
  }, [open]);

  /**
   * Hand what is saved over as a file. A storage failure is reported rather than swallowed: `writeBackup` lets
   * one through for exactly this reason, a download that quietly did not happen being worse than one that says why. A
   * download that did happen says nothing, the browser showing it already, and clears what an earlier attempt said.
   */
  async function exportPrefs() {
    try {
      download(await writeBackup(inventoryStore.unsaved), backupName(new Date()), 'application/json');
      setStatus(null);
    } catch (e) {
      setStatus({ message: storageRefusal(e) ?? sentence(`Could not save a backup: ${said(e)}`), failed: true });
    }
  }

  /**
   * Read a site backup back, over whatever is stored now. What the file omits is left alone, but for the export marks
   * and the Pokémon of another trainer, so a faithful restore is one into a cleared browser, which is the browser's own
   * site data: an import writes through whatever keys it holds, and nothing in the app clears them all.
   *
   * A database another tab has open holds the restore until that tab lets it go, which cannot be hurried from here, so
   * the reader is told what to close.
   *
   * Answers whether there was anything in it to restore.
   */
  async function restore(text: string, by: 'import' | 'restore'): Promise<boolean> {
    const names = await restoreBackup(
      text,
      (brought, takenOut) => {
        eventStore.restored();
        void (takenOut === null ? inventoryStore.restored(brought.includes(POKEMON)) : inventoryStore.takenOut());
        announceImport();

        setStatus({
          message:
            `Restored your ${LIST.format(brought)}.` +
            (takenOut === null ? '' : ` ${takenOut}’s Pokémon were removed, as this backup is another trainer’s.`),
        });
      },
      () => {
        setBusy(by);
        setStatus({ message: 'Another tab of this site is using its saved data. Close it and this will finish.' });
      },
      inventoryStore.unsaved,
    );

    if (names === null) {
      setStatus({ message: 'That backup has nothing saved, so nothing changed.' });
    }

    return names !== null;
  }

  async function importPrefs(file: File) {
    try {
      await restore(await file.text(), 'import');
    } catch (e) {
      setStatus({ message: storageRefusal(e) ?? sentence(`Could not restore that file: ${said(e)}`), failed: true });
    } finally {
      setBusy(null);
    }
  }

  /** Say that Drive has just been saved to or restored from, here and on the next visit. */
  function usedDrive(did: DriveUse['did']) {
    const use = { did, at: new Date() };

    setUsed(use);
    void keepUse(use);
  }

  /**
   * Save over the copy in Drive, but for a browser with nothing of the reader's saved: that is a new device, where the
   * copy is what they came for, and Save is beside Restore. Where the copy has something that this browser has none of,
   * such as filters, or is from a newer version of the site and so may have, it takes two presses, as
   * `restoreFromDrive` does: there is the one copy, so what is saved over is gone. Some of it here is enough for one
   * press, or two devices in use would be asked about at every save.
   */
  async function saveToDrive() {
    const asked = status?.over;

    setBusy('save');
    setStatus(null);

    try {
      const text = await writeBackup(inventoryStore.unsaved);
      const names = namesIn(parseBackup(text));

      if (names.length === 0) {
        setStatus({ message: 'This browser has nothing saved yet, so your Google Drive was left as it was.' });

        return;
      }

      const lost = await losing(names, asked);

      if (lost !== null) {
        setStatus({
          message:
            `Your Google Drive has a backup from ${savedFmt.format(lost.copy.saved)}` +
            (lost.names === null
              ? ', saved by a newer version of this site. Reload this page to update it, or press Save to Drive again ' +
                'to replace the backup.'
              : ` with ${LIST.format(lost.names)} in it, and this browser has none saved. Press Save to Drive again ` +
                'to replace it.'),
          over: lost.copy,
        });

        // So that one reload is enough: within ten minutes of the last, it would run this same version again.
        if (lost.names === null) {
          void latestBuild();
        }

        return;
      }

      const before = await saveCopy(text);

      usedDrive('saved');

      setStatus({
        message:
          before === null
            ? 'Saved to your Google Drive.'
            : `Saved to your Google Drive, replacing the backup from ${savedFmt.format(before.saved)}.`,
      });
    } catch (e) {
      setStatus({ message: storageRefusal(e) ?? sentence(`Could not save to Google Drive: ${said(e)}`), failed: true });
    } finally {
      setBusy(null);
    }
  }

  /**
   * Restore the copy in Drive, in two presses: the first finds it and says when it was saved, and the second writes it
   * over what is here. An import has the file picker to say which file, and to back out of.
   */
  async function restoreFromDrive() {
    const found = status?.found;

    setBusy('restore');
    setStatus(null);

    try {
      if (found) {
        if (await restore(await readCopy(found), 'restore')) {
          usedDrive('restored');
        }

        return;
      }

      const copy = await findCopy();

      setStatus(
        copy === null
          ? { message: 'Your Google Drive has no backup from this site yet.' }
          : {
              message: `Your Google Drive has a backup from ${savedFmt.format(copy.saved)}. Press Restore from Drive again to replace what is saved here.`,
              found: copy,
            },
      );
    } catch (e) {
      setStatus({
        message: storageRefusal(e) ?? sentence(`Could not restore from Google Drive: ${said(e)}`),
        failed: true,
      });
    } finally {
      setBusy(null);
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
              disabled={busy !== null}
              onFile={(file) => void importPrefs(file)}
            >
              {busy === 'import' ? 'Waiting…' : 'Import'}
            </JsonFileButton>
          </div>

          <p class="menu-note">
            Or keep a backup in your Google Drive to use on your other devices. Only this site can open it.
          </p>
          <div class="menu-actions">
            <button
              type="button"
              title="Save everything to your Google Drive, replacing the backup there"
              {...greyed(busy !== null, saveToDrive)}
            >
              {busy === 'save' ? 'Saving…' : 'Save to Drive'}
            </button>
            <button
              type="button"
              title="Restore the backup in your Google Drive, replacing only what it holds"
              {...greyed(busy !== null, restoreFromDrive)}
            >
              {busy === 'restore' ? 'Restoring…' : 'Restore from Drive'}
            </button>
          </div>
          {used && (
            <p class="menu-status menu-when">
              This browser last {used.did === 'saved' ? 'saved to' : 'restored from'} Drive on{' '}
              {savedFmt.format(used.at)}.
            </p>
          )}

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

        <section class="menu-section">
          {/* In a tab of its own, as leaving this page would let go of a phone it holds. */}
          <p class="menu-note">
            <a href="privacy.html" target="_blank" rel="noopener">
              Privacy policy
            </a>
          </p>
        </section>
      </div>
    </div>
  );
}

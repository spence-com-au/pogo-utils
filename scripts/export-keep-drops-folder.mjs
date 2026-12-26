// On Android, pressing Keep on another trainer's export still swaps the kept folder for theirs, so your own newer
// exports are never read again, while the 📱 panel says they are.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { readFileSync } from 'node:fs';
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', ua: 'android', route: 'search', blockImages: true });

  // Android's folder picker, stood in for by the browser's own private folders: `picked` names the one it hands back.
  await s.context.addInitScript(() => {
    FileSystemHandle.prototype.queryPermission = async () => 'granted';
    FileSystemHandle.prototype.requestPermission = async () => 'granted';
    globalThis.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(sessionStorage.getItem('picked'), { create: true });
  });
  await s.page.reload();
  await s.page.waitForTimeout(500);

  /** PGSharp writes an export into one of the phone's folders. */
  const write = (folder, file) =>
    s.page.evaluate(
      async ([folder, text]) => {
        const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
        const writer = await (await directory.getFileHandle('PGSStats.json', { create: true })).createWritable();

        await writer.write(text);
        await writer.close();
      },
      [folder, readFileSync(`${SYN}/${file}`, 'utf8')],
    );

  /** The reader picks a folder in the panel. */
  const choose = async (folder) => {
    await s.page.evaluate((name) => sessionStorage.setItem('picked', name), folder);
    await s.page.getByRole('button', { name: 'Choose folder' }).click();
    await s.page.waitForTimeout(900);
  };

  const note = async () =>
    (await s.page.locator('section[aria-labelledby="phone-yours"] .menu-note').innerText()).replace(/\s+/g, ' ');

  await write('PGSharp', 'three.json');
  await write('OtherPhone', 'other-trainer.json');
  await s.page.locator('.menu.phone .menu-toggle').click();

  await choose('PGSharp');
  console.log('1. Folder PGSharp chosen:', await note());

  await choose('OtherPhone');
  console.log('2. Folder OtherPhone chosen:', (await s.page.locator('dialog[open] h2').innerText()).trim());

  await s.page.locator('dialog[open] .replace-cancel').click();
  await s.page.waitForTimeout(500);
  console.log('3. Keep pressed:', await note());

  await write('PGSharp', 'typical-2000.json');
  await s.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await s.page.waitForTimeout(2000);

  const seen = await note();

  console.log('4. PGSharp exports 2,000 Pokémon for the same trainer, and the reader comes back:', seen);

  await s.page.getByRole('button', { name: 'Refresh' }).click();
  await s.page.waitForTimeout(1200);

  const asked = await s.page.locator('dialog[open] h2').count();

  console.log('5. Refresh pressed:', asked ? (await s.page.locator('dialog[open] h2').innerText()).trim() : await note());
  console.log('Screenshot:', await s.shot('export-keep-drops-folder'));
  console.log('Wanted: Keep keeps the folder too, so step 4 or 5 brings the 2,000 Pokémon.');
  process.exitCode = /2,000/.test(seen) || (!asked && /2,000/.test(await note())) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

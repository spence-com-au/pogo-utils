// On Android, importing a backup made on a computer puts its older Pokémon over the newer ones from PGSharp's folder.
// They stay: coming back to the page or reloading reads nothing, though 📱 says it updates each time you come back.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { readFileSync } from 'node:fs';
import { open, SYN } from '../harness/h.mjs';

const BACKUP = new URL('../data/more/older-backup.json', import.meta.url).pathname;
let s;

const note = async () => {
  const toggle = s.page.locator('.menu.phone .menu-toggle');

  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }

  return (await s.page.locator('section[aria-labelledby="phone-yours"] .menu-note').innerText()).replace(/\s+/g, ' ');
};

try {
  // The computer: an old export is open, the reader's filters are there, and they press Export to bring them over.
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/ancient-time.json`, blockImages: true });
  await s.page.waitForTimeout(500);
  await s.page.locator('.menu.settings .menu-toggle').click();

  const [download] = await Promise.all([
    s.page.waitForEvent('download'),
    s.page.getByRole('button', { name: 'Export', exact: true }).click(),
  ]);

  await download.saveAs(BACKUP);
  await s.close();

  // The phone, where PGSharp's folder is kept and holds a newer export of the same trainer.
  s = await open({ size: 'phone', ua: 'android', route: 'search', blockImages: true });
  await s.context.addInitScript(() => {
    FileSystemHandle.prototype.queryPermission = async () => 'granted';
    FileSystemHandle.prototype.requestPermission = async () => 'granted';
    globalThis.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle('PGSharp', { create: true });
  });
  await s.page.reload();
  await s.page.waitForTimeout(500);
  await s.page.evaluate(async (text) => {
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('PGSharp', { create: true });
    const writer = await (await directory.getFileHandle('PGSStats.json', { create: true })).createWritable();

    await writer.write(text);
    await writer.close();
  }, readFileSync(`${SYN}/typical-2000.json`, 'utf8'));
  await note();
  await s.page.getByRole('button', { name: 'Choose folder' }).click();
  await s.page.waitForTimeout(1200);
  console.log('1. The phone, PGSharp’s folder chosen:', await note());

  await s.page.locator('.menu.settings .menu-toggle').click();

  const [chooser] = await Promise.all([
    s.page.waitForEvent('filechooser'),
    s.page.getByRole('button', { name: 'Import', exact: true }).click(),
  ]);

  await chooser.setFiles(BACKUP);
  await s.page.waitForTimeout(1500);
  console.log('2. The computer’s backup imported:', await note());

  await s.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await s.page.waitForTimeout(1500);

  const back = await note();

  console.log('3. Away and back:', back);
  await s.page.reload();
  await s.page.waitForTimeout(1500);

  const next = await note();

  console.log('4. The next visit:', next);
  console.log('Screenshot:', await s.shot('export-import-hides-newer'));
  await s.page.getByRole('button', { name: 'Refresh' }).click();
  await s.page.waitForTimeout(1200);
  console.log('5. Refresh pressed:', await note());
  console.log('Wanted: the 2,000 newer Pokémon back at step 3 or 4, as the panel promises.');
  process.exitCode = /2,000/.test(back) || /2,000/.test(next) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

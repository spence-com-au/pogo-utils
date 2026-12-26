// Every PGSharp backup the site makes is called PGSBackup.dat, so a week later nobody can tell which file is the newest.
//
// PGSharp dates its own backups (PGSBackup-20261203-002355.dat) and the site dates the backup of its own data in ⚙️.
// The PGSharp tab downloads "PGSBackup.dat" each time and does not say when the last one was made. A browser renames
// the second to "PGSBackup (1).dat", and PGSharp's import replaces favourites with whichever file is picked.
//
// Exits 1 while the file's name holds no date and the page does not say when the last was made, 0 once either does.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'integrations?tab=pgsharp', now: '2026-12-26T12:00:00+11:00', context: { deviceScaleFactor: 2, acceptDownloads: true } });

  const { page } = s;
  await page.waitForTimeout(800);

  const button = page.locator('#panel-pgsharp button', { hasText: /download/i }).first();
  const names = [];

  for (let time = 0; time < 2; time++) {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), button.click()]);

    names.push(file.suggestedFilename());
    await page.waitForTimeout(500);
  }

  await button.scrollIntoViewIfNeeded();
  await s.shot('people-backup-no-date');

  // A week later: does the page say when the last one was made?
  await page.reload();
  await page.waitForTimeout(1200);

  const said = (await page.locator('#panel-pgsharp').innerText()).replace(/\s+/g, ' ');
  const last = /last (backup|download|made)|\b\d{1,2} (Dec|Jan)\b/i.exec(said)?.[0];

  // ⚙️ names its own file by the day.
  await page.locator('.menu.settings .menu-toggle, button[aria-label="Settings"]').first().click();
  await page.waitForTimeout(300);
  const [own] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.getByRole('button', { name: /export|back ?up|save/i }).first().click()]);

  console.log(`Two downloads on the PGSharp tab: ${names.join(', ')}`);
  console.log(`After a reload the tab says of the last one: ${last ?? 'nothing'}`);
  console.log(`The site's own backup, in Settings: ${own.suggestedFilename()}`);

  const dated = names.every((name) => /\d{4}/.test(name));

  console.log(`Want: a date in the name or on the page. Got: ${dated || last ? 'one' : 'neither'}.`);
  process.exitCode = dated || last !== undefined ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

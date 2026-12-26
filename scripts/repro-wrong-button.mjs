// Three buttons on the site take a file. Each turns the right file for another button away without naming that button:
// Import in Settings given PGSStats.json, Open PGSStats.json in the phone panel given a backup that the site made, and
// Import on the Pokédex given either of them.
// Exits 1 while the problem is there, 0 once each answer says where the file goes, 2 if a step could not be done.
// Finishes within 60 s.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open, SYN } from '../harness/h.mjs';

const EXPORT = `${SYN}/three.json`;
const dir = mkdtempSync(join(tmpdir(), 'wrong-button-'));
let s;

try {
  s = await open({ size: 'phone', route: 'events', blockImages: true, exportFile: EXPORT });

  const { page } = s;
  page.setDefaultTimeout(8000);

  const settings = page.locator('.menu.settings');
  const phone = page.locator('.menu.phone');
  const show = async (menu) => {
    const toggle = menu.locator('.menu-toggle');
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  };
  const words = async (place) => (await place.innerText()).replace(/\s+/g, ' ').trim();

  // The site makes its own backup.
  await show(settings);
  const [download] = await Promise.all([page.waitForEvent('download'), settings.getByRole('button', { name: 'Export' }).click()]);
  const backup = join(dir, download.suggestedFilename());
  await download.saveAs(backup);

  const answers = [];

  await settings.locator('input[type=file]').setInputFiles(EXPORT);
  await settings.locator('.menu-status').filter({ hasText: /\S/ }).waitFor();
  answers.push(['Settings, Import, given PGSStats.json', await words(settings.locator('.menu-status')), /phone|📱/i]);
  await page.keyboard.press('Escape');

  await show(phone);
  await phone.locator('input[type=file]').setInputFiles(backup);
  const note = phone.locator('section[aria-labelledby="phone-yours"] .menu-note');
  await note.filter({ hasText: /could not|backup/i }).waitFor();
  answers.push(['Phone panel, Open PGSStats.json, given a backup', (await words(note)).replace(/^.*?read [^.]*\. ?/, ''), /settings|⚙️/i]);
  await page.keyboard.press('Escape');

  await s.go('pokedex?m=shiny');
  for (const [name, file, right] of [
    ['PGSStats.json', EXPORT, /phone|📱/i],
    ['a backup', backup, /settings|⚙️/i],
  ]) {
    await page.locator('.marking input[type=file]').setInputFiles(file);
    const sheet = page.locator('dialog.walk[open]');
    await sheet.waitFor();
    answers.push([`Pokédex, Import, given ${name}`, await words(sheet.locator('p').first()), right]);
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'hidden' });
  }

  let wrong = 0;
  for (const [where, said, right] of answers) {
    const points = right.test(said);
    if (!points) wrong += 1;
    console.log(`${where}: "${said}" | says where the file goes: ${points} (want true)`);
  }
  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', String(error).slice(0, 500));
  process.exitCode = 2;
} finally {
  await s?.close();
  rmSync(dir, { recursive: true, force: true });
}

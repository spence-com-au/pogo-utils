// On an Android phone Search tells the reader to "connect your phone or open your PGSharp export with 📱". 📱 there has
// nothing named open: it has Choose folder. And a folder never read is offered to be read "again".
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', ua: 'android', route: 'search', blockImages: true });
  await s.context.addInitScript(() => {
    const allowed = () => sessionStorage.getItem('allowed') ?? 'granted';

    FileSystemHandle.prototype.queryPermission = async () => allowed();
    globalThis.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle('PGSharp', { create: true });
  });
  await s.page.reload();
  await s.page.waitForTimeout(500);

  const text = async (selector) => (await s.page.locator(selector).first().innerText()).replace(/\s+/g, ' ').trim();
  const search = (await text('main')).match(/No export open yet.*/)?.[0] ?? '';

  console.log('Search:', search);
  await s.page.locator('.menu.phone .menu-toggle').click();

  const buttons = await s.page.locator('section[aria-labelledby="phone-yours"] button').allInnerTexts();

  console.log('📱 under Your Pokémon:', await text('section[aria-labelledby="phone-yours"] .menu-note'), `[${buttons.join('] [')}]`);

  // The folder is chosen before PGSharp has written an export to it. On the next visit Chrome asks again.
  await s.page.getByRole('button', { name: 'Choose folder' }).click();
  await s.page.waitForTimeout(900);
  await s.page.evaluate(() => sessionStorage.setItem('allowed', 'prompt'));
  await s.page.reload();
  await s.page.waitForTimeout(900);

  const bar = await text('.read-bar p');

  await s.page.locator('.menu.phone .menu-toggle').click();
  await s.page.waitForTimeout(200);

  const note = await text('section[aria-labelledby="phone-yours"] .menu-note');

  console.log('The next visit, nothing read so far. The bar:', bar);
  console.log('  📱:', note);
  console.log('Screenshot:', await s.shot('export-android-words'));
  console.log('Wanted: Search names the button that is there, and "again" only once something has been read.');
  process.exitCode = (/open your PGSharp export/.test(search) && !buttons.some((name) => /open/i.test(name))) || (/not been read yet/.test(bar) && /again/.test(note)) ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

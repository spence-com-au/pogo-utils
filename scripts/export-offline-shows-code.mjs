// With the connection gone, opening a good export or coming back to a kept one puts the browser's own error in the 📱
// panel, with the address of a script or a data file in it, and nothing about the connection.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'search', blockImages: true });

  // On a train, say: the page is up, and the connection goes before the reader opens the file.
  await s.context.setOffline(true);

  const first = (await s.openExport(`${SYN}/three.json`, { keepPanel: true })).said.replace(/\s+/g, ' ');

  console.log('Offline, a good export opened. 📱 says:', first);
  console.log('Screenshot:', await s.shot('export-offline-shows-code'));

  // Back online it reads, and is kept. On the next visit one data file does not load.
  await s.context.setOffline(false);
  await s.openExport(`${SYN}/three.json`);
  await s.context.route(/game-master\.json/, (route) => route.abort());
  await s.page.reload();
  await s.page.waitForTimeout(1500);
  await s.page.locator('.menu.phone .menu-toggle').click();

  const next = (await s.page.locator('section[aria-labelledby="phone-yours"] .menu-note').innerText()).replace(/\s+/g, ' ');

  console.log('On the next visit, with one file that would not load. 📱 says:', next);
  console.log('Wanted: plain words, such as that the site could not be reached and the file is fine. No file names, no "fetch".');

  const code = /Failed to fetch|dynamically imported|\.js\b|game-master\.json|https?:/;

  process.exitCode = code.test(first) || code.test(next) ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

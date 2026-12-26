// In a tab left open while the site was updated, opening PGSStats.json makes the page load itself again and drops the
// file that was picked. Nothing says what happened, so the reader sees "No export open yet" and has to start over.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'search', blockImages: true });

  // An update takes the old build's files away, so the one this tab asks for is gone until the page loads again.
  let updated = true;
  let loads = 0;

  await s.context.route(/inventory-read-[^/]*\.js/, (route) =>
    updated ? route.fulfill({ status: 404, body: 'Not found' }) : route.continue(),
  );
  s.page.on('domcontentloaded', () => {
    updated = false;
    loads += 1;
  });

  await s.page.locator('.menu.phone .menu-toggle').click();

  const [chooser] = await Promise.all([
    s.page.waitForEvent('filechooser'),
    s.page.getByRole('button', { name: 'Open PGSStats.json' }).click(),
  ]);

  await chooser.setFiles(`${SYN}/three.json`);
  await s.page.waitForTimeout(4000);

  const open_ = await s.page.locator('.menu.phone .menu-toggle').getAttribute('aria-expanded');
  const page = (await s.page.locator('body').innerText()).replace(/\s+/g, ' ');

  console.log(`The page loaded itself again ${loads} time(s). The 📱 panel is ${open_ === 'true' ? 'open' : 'shut'}.`);
  console.log('Search says:', page.match(/No export open yet.*?match\.|\d+ of \d+ match/)?.[0] ?? page.slice(-200));
  console.log('Screenshot:', await s.shot('export-pick-lost-after-update'));
  console.log('Wanted: the three Pokémon, or a line that says to open the file again.');
  process.exitCode = /3 of 3 match/.test(page) || /again|updated|new version/i.test(page) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

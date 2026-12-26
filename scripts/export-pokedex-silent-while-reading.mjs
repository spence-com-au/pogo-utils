// On a return visit the Pokédex ticks nothing until the kept export has been read, and says nothing of it, where Search
// says "Reading your Pokémon…". It says nothing where the export could not be read either: that is printed too, and does
// not decide the exit code.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { BASE, open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'pokedex', exportFile: `${SYN}/complete-dex.json`, blockImages: true });
  await s.page.waitForTimeout(1500);

  const look = async (page = s.page) => {
    const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');

    return { tag: text.match(/YOURS ?[\d,]*/i)?.[0].trim(), says: text.match(/Reading[^.]{0,20}…|could not be read just now/)?.[0] ?? 'nothing' };
  };

  console.log('With the export open, the Pokédex shows', JSON.stringify(await look()));

  // A slow connection: the site's largest data file takes a while.
  let release;
  const held = new Promise((resolve) => (release = resolve));
  let answer = 'slow';

  await s.context.route(/game-master\.json/, async (route) => {
    if (answer === 'slow') {
      await held;
      await route.continue().catch(() => {});
    } else {
      await route.abort();
    }
  });
  await s.page.reload();
  await s.page.waitForTimeout(2500);

  const reading = await look();

  console.log('Next visit, still loading:', JSON.stringify(reading));
  console.log('Screenshot:', await s.shot('export-pokedex-silent-while-reading'));

  const search = await s.context.newPage();

  await search.goto(`${BASE}#/search`);
  await search.waitForTimeout(1500);
  console.log('Search at the same moment:', JSON.stringify(await look(search)));
  await search.close();

  // The file does not load at all.
  release();
  answer = 'none';
  await s.page.waitForTimeout(500);
  await s.page.reload();
  await s.page.waitForTimeout(1800);

  const failed = await look();

  console.log('Next visit, the file did not load:', JSON.stringify(failed));
  console.log('Wanted: the Pokédex says that it is still reading your Pokémon.');
  process.exitCode = reading.says === 'nothing' ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

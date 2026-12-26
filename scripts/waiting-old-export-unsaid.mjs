// On a computer the site keeps the export that was opened by hand and answers from it on every later visit. A search
// for what was caught in the last days then finds less and less, and in the end nothing, and the page does not say that
// the Pokémon it searched are days or weeks old. Only the 📱 panel does. On Android a bar on every page says how old
// they are and offers to read them again.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

/** An hour after PGSharp wrote the made-up export. */
const WRITTEN = Date.parse('2026-12-24T21:00:00+11:00');
const DAY = 86_400_000;
let s;

try {
  s = await open({
    size: 'desktop',
    route: 'search',
    exportFile: `${SYN}/typical-2000.json`,
    blockImages: true,
    offlineExternal: true,
    now: new Date(WRITTEN).toISOString(),
  });

  const { page } = s;
  let silent = false;

  await page.waitForTimeout(2500);

  for (const days of [0, 2, 7, 30]) {
    await page.goto('about:blank');
    await page.clock.setSystemTime(new Date(WRITTEN + days * DAY));

    const found = [];

    for (const span of ['0.1', '0.7']) {
      await s.go(`search?q=A1_Rage.${span}`);
      await page.locator('#resultsLabel').waitFor();
      await page.waitForTimeout(700);
      found.push(`age${span.replace('.', '-')} ${(await page.locator('#resultsLabel').innerText()).replace(/\s+/g, ' ').trim()}`);
    }

    const words = (await page.locator('body').innerText())
      .split('\n')
      .filter((line) => /\bago\b|yesterday|as of|exported|read on|out of date|days old/i.test(line));

    silent ||= days >= 2 && words.length === 0;
    console.log(`${String(days).padStart(2)} days after the export: ${found.join(', ')}. The page on how old they are: ${words.join(' | ') || 'nothing'}`);
  }

  console.log('Screenshot:', await s.shot('waiting-old-export-unsaid'));
  await page.locator('.menu.phone .menu-toggle').click();
  await page.waitForTimeout(500);

  const note = (await page.locator('section[aria-labelledby="phone-yours"] .menu-note').innerText()).replace(/\s+/g, ' ');

  console.log(`  in the 📱 panel, once opened: "…${note.match(/exported.*?read[^.]*/)?.[0] ?? note}…"`);
  console.log('Wanted: Search says how old the Pokémon are once that can change its answer, such as "0 of 2,000 match, as of 24 December".');
  process.exitCode = silent ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

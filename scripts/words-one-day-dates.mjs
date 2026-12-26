// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Reads the line under each event's name on Cards for a day that is written twice.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'events', blockImages: true });
  const { page } = s;

  await page.locator('.card .when').first().waitFor();
  await page.waitForTimeout(800);

  const cards = await page.evaluate(() =>
    [...document.querySelectorAll('.card')].map((card) => ({
      name: card.querySelector('h3')?.innerText.trim() ?? '',
      when: card.querySelector('.when')?.innerText.replace(/\s+/g, ' ').trim() ?? '',
    })),
  );
  const twice = cards.filter(({ when }) => {
    const [, from, to] = /^(.+?), [\d:]+ [ap]m – (.+?), [\d:]+ [ap]m/.exec(when) ?? [];
    return from !== undefined && from === to;
  });

  // One day said once, as it should be, which is what tells a mended page from one with no such event on it.
  const once = cards.filter(({ when }) => /^[^–]*\d, [\d:]+( [ap]m)?\s*–\s*[\d:]+/.test(when));

  if (twice.length === 0 && once.length === 0) throw new Error('No event of one day is on the page');

  for (const { name, when } of twice) console.log(`  ${name}: ${when}`);
  console.log(`${twice.length} of ${cards.length} cards write one day twice (want 0)`);

  const first = page.locator('.card', { hasText: twice.at(1)?.name ?? twice[0]?.name ?? '' }).first();

  // Twice, since the pictures that come into view on the way push the card on.
  for (let turn = 0; turn < 2; turn++) {
    await first.evaluate((card) => card.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.waitForTimeout(1200);
  }

  await s.shot('words-one-day-dates');
  process.exitCode = twice.length > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

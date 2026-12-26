// Group the results by Family: any family you have two species of is a big card with nothing on it but a name and a
// count, though the card names one of its species ("Bulbasaur family"). Exits 1 while such a card has no picture, 0 once
// each has one, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json` });
  s.page.setDefaultTimeout(8000);
  await s.page.waitForSelector('ul.mons > li');
  await s.page.locator('.group-by').click();
  await s.page.locator('#groupFields label', { hasText: 'Family' }).click();
  await s.page.keyboard.press('Escape');
  await s.page.evaluate(() => {
    location.hash = '#/search?g=family&o=count';
  });
  await s.page.waitForTimeout(3000);

  const cards = await s.page.evaluate(() =>
    [...document.querySelectorAll('ul.mons:not([hidden]) > li')].map((card) => ({
      says: card.innerText.replace(/\s+/g, ' ').trim(),
      drawn: card.querySelector('.portrait img') !== null,
    })),
  );

  await s.shot('cards-family-blank');

  if (cards.length === 0 || !cards.some(({ says }) => /family/.test(says))) {
    throw new Error('the results are not grouped by family');
  }

  const blank = cards.filter(({ drawn }) => !drawn);

  console.log(`${blank.length} of the first ${cards.length} family cards have no picture (want 0): ${blank.map(({ says }) => says).join('; ')}`);
  process.exitCode = blank.length > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

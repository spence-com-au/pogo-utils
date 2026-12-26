// Costumes whose name on the card and in the details is the game files' code rather than words: "GO Fest 2024 Sscarf",
// "Costume 2", or only a year. Exits 1 while any is shown, 0 once none is, 2 if a step could not be done.
import { open } from '../harness/h.mjs';

const CODES = /[SM](scarf|tiara)\b|^Costume \d+$|^\d{4}$|\bAnniv\b|^Gems \d|^Coin [A-Z]\d/;
let s;

try {
  s = await open({
    size: 'desktop',
    route: 'search',
    exportFile: new URL('../data/more/cards-costume-names.json', import.meta.url).pathname,
  });
  s.page.setDefaultTimeout(8000);
  await s.page.waitForSelector('ul.mons > li');
  await s.page.waitForTimeout(2500);
  await s.page.evaluate(() => scrollTo(0, 290));
  await s.page.waitForTimeout(700);
  await s.shot('cards-costume-names');
  await s.page.evaluate(() => scrollTo(0, 0));

  // Every card by the details, since the list draws only the cards near the window.
  await s.page.locator('ul.mons > li button').first().click();
  await s.page.waitForSelector('dialog.mon-detail[open]');

  const seen = [];

  for (let i = 0; i < 12; i++) {
    seen.push(
      await s.page.evaluate(() => {
        const dialog = document.querySelector('dialog.mon-detail[open]');
        const label = [...dialog.querySelectorAll('dt')].find((dt) => dt.textContent.trim() === 'Costume');

        return { name: dialog.querySelector('#monName').textContent.trim(), costume: label?.nextElementSibling.textContent.trim() ?? '' };
      }),
    );
    await s.page.keyboard.press('ArrowRight');
    await s.page.waitForTimeout(150);
  }

  if (seen.every(({ costume }) => costume === '')) {
    throw new Error('no costume was shown at all');
  }

  const codes = seen.filter(({ costume }) => CODES.test(costume));

  for (const { name, costume } of seen) {
    console.log(`${CODES.test(costume) ? 'code ' : 'words'}  ${name}: ${costume}`);
  }

  console.log(`${codes.length} of ${seen.length} costumes are named by a code (want 0).`);
  process.exitCode = codes.length > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

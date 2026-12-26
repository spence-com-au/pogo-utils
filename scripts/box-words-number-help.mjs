// The line under the Search box once a term that needs a number is picked. After HP it explains IVs and says nothing on
// HP itself; after four others it asks for another term and not for the number. Exits 1 while either holds, 0 once
// neither does, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

/** What is picked, what is typed to find it, and what its line has to hold. */
const PICKS = [
  ['HP', 'hp', /\bHP\b(?! IV)/],
  ['Quantity', 'quant', /number|how many/i],
  ['Mega Level', 'mega l', /number|level/i],
  ['Dynamax Moves', 'dynamax m', /number|how many/i],
  ['Gigantamax Moves', 'gigantamax m', /number|how many/i],
];
let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  const { page } = s;
  let wrong = 0;

  for (const [name, typed, wants] of PICKS) {
    await page.locator('.output .meta button', { hasText: 'Clear' }).click();

    if ((await page.locator('.builder .add').count()) > 0) {
      await page.locator('.builder .add').click();
    }

    await page.locator('#query').fill(typed);
    await page.waitForTimeout(250);
    await page
      .locator('#suggestions > li[role=option]')
      .filter({ has: page.locator('.called', { hasText: new RegExp(`^${name}$`) }) })
      .first()
      .click();
    await page.waitForTimeout(250);

    const line = await page.evaluate(
      () =>
        [...document.querySelectorAll('.popup > .help')]
          .find((one) => !one.hidden)
          ?.innerText.replace(/\s+/g, ' ')
          .trim() ?? '',
    );
    const good = wants.test(line);

    if (!good) {
      wrong += 1;
    }

    console.log(`${good ? 'fine ' : 'WRONG'} ${name}: the box holds "${await page.locator('#query').inputValue()}", the line says "${line}"`);

    if (name === 'HP') {
      await page.keyboard.type('4');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(600);
      console.log(`      4 typed after it: ${(await page.locator('.results h2').innerText()).replace(/\s+/g, ' ')}`);
    }
  }

  console.log(`${wrong} of ${PICKS.length} lines are wrong (want 0)`);
  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

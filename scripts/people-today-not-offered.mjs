// "What did I catch today?" Typing today, yesterday, week or November into the Search box offers nothing, and Age,
// the term that answers it, never says that its number is days.
//
// The list says "Every term is in the list that opens as you type, with what it means" (the help). Age is listed as
// "Age / Ranges", then asks "Add a number or a span." The pill reads "Age 1".
//
// Exits 1 while no word for time leads to Age or Catch Date, or while nothing says days. 0 once both are put right.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/typical-2000.json`, context: { deviceScaleFactor: 2 } });

  const { page } = s;
  const box = page.locator('#query');
  const offers = async () => (await page.locator('[role=option]').allInnerTexts()).map((row) => row.split('\n')[0].trim());

  await page.locator('.builder .add').click();
  await page.waitForTimeout(300);

  let led = 0;
  const WORDS = ['today', 'yesterday', 'day', 'week', 'recent', 'november', '2026-11'];

  for (const word of WORDS) {
    await box.fill(word);
    await page.waitForTimeout(350);

    const rows = await offers();

    led += rows.some((row) => /^(Age|Catch Date)/.test(row)) ? 1 : 0;
    console.log(`"${word}" offers: ${rows.length > 0 ? rows.join(', ') : 'nothing'}`);

    if (word === 'today') {
      await s.shot('people-today-not-offered-1');
    }
  }

  // Age, found by its own name.
  const said = [];
  const listen = async () =>
    said.push(
      await page.locator('.builder').evaluate((builder) => {
        // The box, its list and its pills, without the results below.
        const parts = [...builder.querySelectorAll('*')].filter((element) => element.closest('.results, .filters, main h2, ul.mons') === null);

        return parts
          .flatMap((element) => [
            [...element.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent).join(' '),
            element.getAttribute('title') ?? '',
            element.getAttribute('aria-label') ?? '',
            element.getAttribute('placeholder') ?? '',
          ])
          .join('\n');
      }),
    );

  await box.fill('age');
  await page.waitForTimeout(350);
  await listen();
  await page.locator('[role=option]', { hasText: /^Age/ }).first().click();
  await page.waitForTimeout(400);
  await listen();
  await s.shot('people-today-not-offered-2');
  await page.keyboard.type('1');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await listen();

  const days = said.join('\n').match(/[^\n]*\bdays?\b[^\n]*/i)?.[0];

  console.log(`Age, as listed, as picked and as a pill: ${days === undefined ? 'nothing says days' : `"${days.trim()}"`}`);
  console.log(`Want: words such as today lead to Age or Catch Date, and Age says days. Got: ${led} of ${WORDS.length} words do, and Age ${days === undefined ? 'does not' : 'does'}.`);
  process.exitCode = led > 0 && days !== undefined ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

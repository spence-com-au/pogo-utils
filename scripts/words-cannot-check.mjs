// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Picks terms the export cannot answer, and the built-in filter that holds one, and reads what the page answers.
import { open, SYN } from '../harness/h.mjs';

/** What is picked, what is typed to find it, and a word that any true reason would hold. */
const CASES = [
  ['Can Evolve Now', 'can evolve', /cand/i],
  ['Weather Boosted', 'weather', /weather (where|now|is)|no weather/i],
  ['Remote Raid', 'remote raid', /kind of raid|which raid|only that|how it was caught/i],
];
let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  const { page } = s;
  let wrong = 0;

  const answer = async () => {
    await page.waitForTimeout(600);
    return (await page.locator('.results').innerText()).replace(/\s+/g, ' ').trim();
  };

  for (const [name, typed, reason] of CASES) {
    await page.locator('.output .meta button', { hasText: 'Clear' }).click();
    if (await page.locator('.builder .add').count()) await page.locator('.builder .add').click();
    await page.locator('#query').fill(typed);
    await page.waitForTimeout(250);
    const row = page.locator('#suggestions > li[role=option]').filter({ has: page.locator('.called', { hasText: new RegExp(`^${name}$`) }) }).first();
    const said = (await row.innerText()).replace(/\s+/g, ' ');
    await row.dispatchEvent('mousedown');
    await page.locator('#query').press('Enter');
    const results = await answer();
    const named = results.includes(name);
    const why = reason.test(results);

    if (!named || !why) wrong++;
    if (name === 'Can Evolve Now') await s.shot('words-cannot-check');
    console.log(`Picked "${said}". The page answers: ${results}\n  names what was picked: ${named}; says why: ${why}`);
  }

  await page.locator('.output .meta button', { hasText: 'Clear' }).click();
  await page.locator('#filtersLabel button').first().click();
  await page.locator('.filters .saved button', { hasText: 'Safe to transfer' }).first().click();
  const transfer = await answer();
  if (!/language tag/i.test(transfer)) wrong++;
  await s.shot('words-cannot-check-transfer');
  console.log(`Pressed "Safe to transfer". The page answers: ${transfer}`);

  console.log(`${wrong} of ${CASES.length + 1} answers name the game's code or give no reason (want 0)`);
  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

// The Count row in the list that opens after "sort by" says two opposite things: "Smallest first" and "The biggest
// results group first". Exits 1 while it does, 0 once it does not, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  const { page } = s;

  await page.locator('.builder .add').first().click();
  await page.locator('#query').pressSequentially('| group by species | sort by cou', { delay: 10 });
  await page.waitForTimeout(300);

  const row = page.locator('[role="listbox"] [role="option"]').first();
  const said = (await row.innerText()).replace(/\s+/g, ' ').trim();

  await row.click();
  await page.keyboard.press('Enter');
  await page.mouse.click(1240, 780);
  await page.waitForTimeout(1000);

  const sizes = (await page.locator('.results').first().innerText()).split('\n').filter((line) => /^\d+$/.test(line)).slice(0, 5);

  console.log(`The row: "${said}"`);
  console.log(`Once taken, the first groups hold ${sizes.join(', ')} Pokémon.`);
  process.exitCode = /smallest first/i.test(said) && /biggest[^.]*first/i.test(said) ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

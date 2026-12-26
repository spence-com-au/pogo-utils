// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// Filters named with numbers: the order the Filters panel lists them in, and the order the Search box lists the same
// names in after `filter(`.
import { open } from '../harness/h.mjs';

const WANT = ['Team 1', 'Team 2', 'Team 3', 'Team 10', 'Team 11'];

let s;

try {
  s = await open({ size: 'desktop', route: 'search', blockImages: true });

  const { page } = s;
  const teams = (all) => all.map((one) => one.match(/Team \d+/)?.[0]).filter(Boolean);

  await page.evaluate((names) => {
    localStorage.setItem(
      'pogo-utils:search:favourites',
      JSON.stringify(names.map((label, index) => ({ label, fragment: `q=A1_Rdex.${index + 1}.${index + 1}` }))),
    );
    localStorage.setItem('pogo-utils:search:collapsed', '[]');
  }, WANT);
  await page.reload();
  await page.waitForTimeout(600);

  const panel = teams(await page.locator('.filters .saved').allInnerTexts());

  await s.shot('filters-number-order');
  await page.locator('.builder .add').first().click();
  await page.locator('#query').pressSequentially('filter(team', { delay: 20 });
  await page.waitForTimeout(500);

  const listed = teams(await page.locator('[role="listbox"] [role="option"]').allInnerTexts());

  console.log(`The Filters panel: ${panel.join(', ')}`);
  console.log(`The Search box's list: ${listed.join(', ')}`);
  console.log(`Want both: ${WANT.join(', ')}`);

  if (panel.length !== WANT.length || listed.length !== WANT.length) {
    throw new Error('not every filter was listed');
  }

  process.exitCode = [panel, listed].every((names) => names.join() === WANT.join()) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

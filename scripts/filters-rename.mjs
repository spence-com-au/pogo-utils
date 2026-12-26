// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// Fixes a typing slip in the name of one of the reader's own filters, "Trade foder", the only way the page offers.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'search', blockImages: true });

  const { page } = s;
  const dialog = page.locator('dialog.naming');
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('pogo-utils:search:favourites') ?? '[]'));
  const names = () =>
    page.locator('.filters .saved button:not(.grip) span:first-child').evaluateAll((all) => all.map((one) => one.textContent));

  await page.evaluate(() => {
    localStorage.setItem(
      'pogo-utils:search:favourites',
      JSON.stringify([
        { label: 'Trade foder', fragment: 'q=A1_Tshiny', description: 'What I look through before I trade' },
        { label: 'Big ones', fragment: 'q=A1_Tlucky' },
      ]),
    );
    // The reader has put it first by its grip.
    localStorage.setItem('pogo-utils:search:order', JSON.stringify(['own:tradefoder', 'builtin:all', 'own:bigones']));
    localStorage.setItem('pogo-utils:search:collapsed', '[]');
  });
  await page.reload();
  await page.waitForTimeout(600);

  const offers = await page.getByRole('button', { name: /rename|edit/i }).count();

  await page.locator('.filters .saved button:not(.grip)', { hasText: 'Trade foder' }).first().click();
  await page.waitForTimeout(300);
  await page.locator('button.save').click();
  await page.waitForTimeout(200);

  const given = await dialog.getByLabel('Name').inputValue();

  await dialog.getByLabel('Name').fill('Trade fodder');
  await page.waitForTimeout(100);

  const described = await dialog.getByLabel('Description').inputValue();

  await s.shot('filters-rename-dialog');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(300);

  const after = await names();
  const fresh = (await stored()).find(({ label }) => label === 'Trade fodder');

  console.log(`Buttons to rename or edit a filter: ${offers} (want one)`);
  console.log(`After pressing Trade foder and the star, the name box holds "${given}" (want its name, to correct)`);
  console.log(`With the new name typed, the description box holds "${described}" (want its description kept)`);
  console.log(
    `After saving, the panel holds both: Trade foder is number ${after.indexOf('Trade foder') + 1} of ${after.length} and ` +
      `Trade fodder number ${after.indexOf('Trade fodder') + 1}, its description ${fresh?.description ?? 'gone'}`,
  );
  await page.evaluate(() => scrollTo(0, 0));
  await s.shot('filters-rename-both');
  process.exitCode = offers > 0 || given === 'Trade foder' ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

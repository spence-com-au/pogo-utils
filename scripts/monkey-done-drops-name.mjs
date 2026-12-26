// In the Pokédex's PGSharp filters sheet, a name typed for a filter is thrown away by Done, with nothing said: a new
// filter is not saved, and one being renamed keeps its old name. Exits 1 while the problem is there, 0 once it is gone,
// 2 if a step could not be done. Finishes within 60 s.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'pokedex?m=xxl&q=pika', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  const { page } = s;
  const sheet = page.locator('dialog.pgsharp[open]');
  const name = sheet.locator('input[aria-label="Filter name"]');
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('pogo-utils:pgsharp:filters') ?? '[]').map((one) => one.name));
  const openSheet = async () => {
    if ((await sheet.count()) > 0) return;

    await page.locator('.actions .round').first().waitFor();
    await page.locator('.round[aria-label="PGSharp filters"], .round[title="PGSharp filters"]').first().tap();
    await sheet.waitFor();
    await page.waitForTimeout(300);
  };
  const type = async (text) => {
    await name.last().tap();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(text);
    await page.waitForTimeout(200);
  };
  const done = async () => {
    await sheet.locator('.meta .done').tap();
    await page.waitForTimeout(500);
  };

  /** Whether the name typed is still to be seen: in its box, where the window has stayed open, or in words on the page. */
  const told = async (text) =>
    (await name.evaluateAll((all) => all.map((one) => one.value))).includes(text) ||
    (await page.locator('body').innerText()).includes(text);

  await openSheet();
  await type('Pika hunt');
  await s.shot('monkey-done-drops-name-new');
  await done();

  const first = await kept();
  const firstLost = !first.includes('Pika hunt') && !(await told('Pika hunt'));

  console.log(`New filter named "Pika hunt", then Done: filters kept ${JSON.stringify(first)}, still to be seen: ${await told('Pika hunt')}`);

  await openSheet();
  await type('Big Pikachu');
  await sheet.locator('button[type=submit]').last().tap();
  await page.waitForTimeout(400);

  if (!(await kept()).includes('Big Pikachu')) {
    throw new Error('Save did not keep the filter');
  }

  await sheet.locator('button', { hasText: /^Rename$/ }).first().tap();
  await page.waitForTimeout(200);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Huge Pikachu');
  await page.waitForTimeout(200);
  await s.shot('monkey-done-drops-name-rename');
  await done();

  const second = await kept();
  const secondLost = !second.includes('Huge Pikachu') && !(await told('Huge Pikachu'));

  console.log(`"Big Pikachu" renamed "Huge Pikachu", then Done: filters kept ${JSON.stringify(second)}, still to be seen: ${await told('Huge Pikachu')}`);
  console.log(`Lost ${Number(firstLost) + Number(secondLost)} of 2 names without a word (want 0)`);
  process.exitCode = firstLost || secondLost ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Opens a species on the Pokédex in a new browser, where nothing is registered, and reads its table. Then marks all four
// and reads it again. Does the last row say anything different, in words or by a mark?
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: process.env.SIZE ?? 'desktop', route: 'pokedex?n=25', context: { deviceScaleFactor: 2 } });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.locator('dialog.detail[open]').waitFor();
  await page.waitForTimeout(1200);

  /** The table's rows as they are read by eye: a row's name, then its words and any mark drawn before or after them. */
  const rows = () =>
    page.locator('dialog.detail dl').first().evaluate((table) =>
      [...table.querySelectorAll('dt')].map((name) => {
        const marks = [...name.nextElementSibling.querySelectorAll('.chip')].flatMap((chip) =>
          ['::before', '::after'].map((part) => getComputedStyle(chip, part).content).filter((one) => !['none', 'normal', '""'].includes(one)).concat([...chip.querySelectorAll('svg, img')].map((one) => one.tagName)),
        );
        return { name: name.innerText, says: name.nextElementSibling.innerText.replace(/\s+/g, ' ').trim(), marks: marks.join(' ') };
      }),
    );
  const shot = async (name) => {
    await page.mouse.move(2, 2);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(300);
    const box = await page.locator('dialog.detail dl').first().boundingBox();
    await s.shot(name, { clip: { x: box.x - 10, y: box.y - 10, width: box.width + 20, height: box.height + 20 } });
  };

  const none = await rows();
  await page.locator('dialog.detail dl').first().scrollIntoViewIfNeeded();
  await shot('looks-registered-none');
  const off = page.locator('dialog.detail .chip[aria-pressed="false"]');
  while ((await off.count()) > 0) {
    await off.first().click();
    await page.waitForTimeout(80);
  }
  const pressed = await page.locator('dialog.detail .chip[aria-pressed="true"]').count();
  const all = await rows();
  await shot('looks-registered-all');

  const row = (one) => one.find(({ name }) => /registered/i.test(name));
  console.log('A species with nothing registered. Its table reads:');
  for (const { name, says } of none) console.log(`  ${name}: ${says}`);
  console.log(`With all ${pressed} of them marked, the last row reads:\n  ${row(all).name}: ${row(all).says}`);
  const same = row(none).says === row(all).says && row(none).marks === row(all).marks;
  console.log(same ? 'The row reads the same with none as with all four: only the colour behind the words changes.' : 'The row reads differently with none registered.');
  process.exitCode = same ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// Presses a built-in filter twice, 120 ms apart, at the same place, as a double click or a double tap does. Pressing the
// same filter twice should leave that filter in the box. Also double-clicks Save in the save dialog, which lies in front
// of the filters. Prints which card is lit once one press has settled, without counting it.
import { BASE, open } from '../harness/h.mjs';

let s;
let wrong = 0;

/** The name of the filter in the box, or All Pokémon for an empty one, which is what that filter leaves. */
const inBox = async (page) =>
  (await page.locator('.pills').innerText()).match(/filter\(([^)]*)\)/)?.[1] ?? 'All Pokémon (an empty box)';

try {
  for (const size of ['desktop', 'phone']) {
    s = await open({ size, route: 'search', blockImages: true });

    const { page } = s;

    /** A tap, or a click, `count` being 2 for the second of a pair, as a browser counts the presses of a double click. */
    const press = async (x, y, count = 1) => {
      if (size === 'phone') {
        await page.touchscreen.tap(x, y);

        return;
      }

      await page.mouse.move(x, y);
      await page.mouse.down({ clickCount: count });
      await page.mouse.up({ clickCount: count });
    };

    await page.locator('#filtersLabel button').click();
    await page.waitForTimeout(200);

    for (const name of ['Legacy moves', 'Safe to transfer']) {
      await page.goto(`${BASE}#/search`);
      await page.waitForTimeout(400);
      await page.evaluate(() => scrollTo(0, 0));

      const card = page.locator('.filters .saved button:not(.grip)', { hasText: name }).first();
      const box = await card.boundingBox();
      const [x, y] = [box.x + 40, box.y + 14];

      await press(x, y);
      await page.waitForTimeout(120);
      await press(x, y, 2);
      await page.waitForTimeout(500);

      const got = await inBox(page);

      wrong += got === name ? 0 : 1;
      console.log(`${size}: ${name} pressed twice quickly leaves ${got} in the box (want ${name})`);

      if (size === 'phone' && name === 'Safe to transfer') {
        await s.shot('filters-double-press-phone');
      }
    }

    if (size === 'desktop') {
      await page.goto(`${BASE}#/search`);
      await page.waitForTimeout(400);

      const box = await page.locator('.filters .saved button:not(.grip)', { hasText: 'Legacy moves' }).first().boundingBox();

      await page.mouse.move(box.x + 40, box.y + 14);
      await page.mouse.click(box.x + 40, box.y + 14);
      await page.waitForTimeout(500);
      await page.mouse.move(box.x + 41, box.y + 14);
      await page.waitForTimeout(200);

      const lit = await page.locator('.filters .saved:hover button:not(.grip) span').first().innerText();

      console.log(`desktop: Legacy moves pressed once, the card lit under the pointer is ${lit} (only for information)`);
      await s.shot('filters-double-press-desktop');

      await page.goto(`${BASE}#/search?q=A1_Tshiny`);
      await page.waitForTimeout(400);
      await page.locator('button.save').click();
      await page.locator('dialog.naming').getByLabel('Name').fill('All my shinies');

      const save = await page.locator('dialog.naming').getByRole('button', { name: 'Save' }).boundingBox();

      await page.mouse.dblclick(save.x + save.width / 2, save.y + save.height / 2, { delay: 40 });
      await page.waitForTimeout(500);

      const left = (await page.locator('.pills').innerText()).replace(/\s+/g, ' ');

      wrong += /Shiny/.test(left) ? 0 : 1;
      console.log(`desktop: Save double-clicked for a search for Shiny leaves "${left}" in the box (want Shiny)`);
    }

    await s.close();
    s = undefined;
  }

  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

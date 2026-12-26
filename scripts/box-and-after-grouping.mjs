// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// With a grouping or a sort on, the box shows it after the search: `shiny | group by species | sort by !cp`. Going on
// at the end with `& lucky`, as the tip under the box says to, turns the grouping and the sort into two more names to
// find. Nothing matches, and both are switched off. The same word typed without the `&` is put in the right place.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json` });
  const { page } = s;

  /** Starts from a grouped and sorted search, opens the box, presses past the end of its text and goes on typing. */
  const goOn = async (added) => {
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.locator('.builder .add').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('!shiny | group by species | sort by !cp');
    await page.locator('#query').blur();
    await page.waitForTimeout(700);
    await page.locator('.builder .add').click();
    await page.waitForTimeout(150);

    const box = await page.locator('#query').boundingBox();

    await page.mouse.click(box.x + box.width - 12, box.y + box.height / 2);
    await page.waitForTimeout(500);
    await page.keyboard.type(added);
    await page.waitForTimeout(150);

    const typed = await page.locator('#query').inputValue();

    await page.locator('#query').blur();
    await page.waitForTimeout(700);

    return {
      typed,
      pills: await page
        .locator('.pills .pill')
        .evaluateAll((all) =>
          all.map((one) => `${one.classList.contains('out') ? '!' : ''}${one.querySelector('.name').innerText.trim()}`),
        ),
      count: (await page.locator('#resultsLabel').innerText()).replace(/\s+/g, ' ').trim(),
      address: page.url().split('?')[1] ?? '',
    };
  };

  const control = await goOn('!lucky');

  console.log('Without the &:', JSON.stringify(control));

  if (control.pills.length !== 2) throw new Error('a word typed there without an & should be added to the search');

  let wrong = 0;

  for (const added of [' & !lucky', '& !lucky', ' & 4*']) {
    const got = await goOn(added);

    if (added === ' & !lucky') await s.shot('box-and-after-grouping');
    if (added === ' & 4*') await s.shot('box-and-after-grouping-names');

    const bad = got.pills.length !== 2 || !/g=species/.test(got.address);

    wrong += bad ? 1 : 0;
    console.log(`${bad ? 'BUG' : 'ok '} ${JSON.stringify(added)}: ${JSON.stringify(got)}`);
  }

  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

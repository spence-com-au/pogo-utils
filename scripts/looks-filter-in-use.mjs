// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Presses a filter that comes with the site, then one the reader saved, takes the pointer away each time, and asks which
// filter the page shows as the one in use: is its card drawn or named any differently from the rest, and is its name
// anywhere outside the list?
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: process.env.SIZE ?? 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json` });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.evaluate(() => {
    localStorage.setItem(
      'pogo-utils:search:favourites',
      JSON.stringify([
        { label: 'Lucky trades', fragment: 'q=A1_Tlucky' },
        { label: 'Shiny gifts', fragment: 'q=A1_Tshiny' },
      ]),
    );
    localStorage.setItem('pogo-utils:search:collapsed', '[]');
  });
  await page.reload();
  await page.waitForTimeout(2000);

  /** All that tells one filter's card from another: its ground, its edge, its words' colour and weight, its marks. */
  const cards = () =>
    page.locator('.filters .saved').evaluateAll((all) =>
      all.map((card) => {
        const press = card.querySelector('button:not(.grip):not(.drop)');
        const [c, b] = [getComputedStyle(card), getComputedStyle(press)];
        return {
          name: press.querySelector('span').textContent,
          own: card.querySelectorAll('.drop').length > 1,
          look: [
            c.backgroundColor, c.borderColor, c.borderWidth, c.outlineStyle, c.boxShadow, c.opacity,
            b.backgroundColor, b.color, b.fontWeight, b.textDecorationLine,
            press.getAttribute('aria-pressed'), press.getAttribute('aria-current'), card.getAttribute('aria-current'),
          ].join(' '),
        };
      }),
    );
  let unmarked = 0;

  for (const [i, name] of ['Nundo', 'Shiny gifts'].entries()) {
    await page.locator('.filters .saved button:not(.grip):not(.drop)', { hasText: name }).first().click();
    await page.waitForTimeout(300);
    await page.evaluate(() => document.activeElement?.blur());
    await page.mouse.move(4, 500);
    await page.waitForTimeout(400);

    const all = await cards();
    const pressed = all.find((card) => card.name === name);
    const rest = all.filter((card) => card !== pressed && card.own === pressed.own);
    const alike = rest.filter((card) => card.look === pressed.look).length;
    const elsewhere = await page.evaluate((name) => {
      const list = document.querySelector('#filtersBody');
      const walk = document.createTreeWalker(document.querySelector('main') ?? document.body, NodeFilter.SHOW_TEXT);
      let found = false;
      while (walk.nextNode()) {
        const at = walk.currentNode.parentElement;
        if (!list.contains(at) && walk.currentNode.data.includes(name) && at.getBoundingClientRect().width > 1) found = true;
      }
      return found;
    }, name);
    const box = (await page.locator('.output .pills').innerText()).replace(/\s+/g, ' ').trim();

    console.log(`${name} pressed. The box reads "${box}".`);
    console.log(`  Its card looks the same as ${alike} of the ${rest.length} others of its kind (want 0).`);
    console.log(`  Its name is ${elsewhere ? 'also' : 'nowhere'} outside the list.`);
    unmarked += alike > 0 ? 1 : 0;
    await s.shot(`looks-filter-in-use-${i + 1}`);
  }

  console.log(`Filters in use that nothing in the list marks: ${unmarked} of 2 (want 0)`);
  process.exitCode = unmarked === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

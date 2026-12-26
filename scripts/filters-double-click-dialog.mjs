// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// Double-clicks what opens a window on a computer: the star that saves a search, the ? beside it, a Pokemon on Search and
// one on the Pokedex. The window should be open afterwards.
import { BASE, open, SYN } from '../harness/h.mjs';

let s;
let shut = 0;

try {
  s = await open({ size: 'desktop', route: 'search?q=A1_Tshiny', exportFile: `${SYN}/casual-300.json`, blockImages: true });

  const { page } = s;
  const isOpen = async () => (await page.locator('dialog[open]').count()) > 0;

  const twice = async (what, target, shot) => {
    await target.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);

    const box = await target.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];

    await page.mouse.click(x, y);
    await page.waitForTimeout(400);

    const once = await isOpen();

    if (shot) {
      await s.shot(`filters-double-click-dialog-${shot}-once`);
    }

    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);
    await page.mouse.dblclick(x, y, { delay: 40 });
    await page.waitForTimeout(500);

    const after = await isOpen();

    if (shot) {
      await s.shot(`filters-double-click-dialog-${shot}-twice`);
    }

    if (!once) {
      throw new Error(`one click on ${what} opened nothing`);
    }

    shut += after ? 0 : 1;
    console.log(`${what}: one click opens its window; a double click leaves it ${after ? 'open' : 'shut'} (want open)`);

    if (after) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }
  };

  await twice('The star, to save a search', page.locator('button.save'));
  await twice('The ? beside it', page.getByRole('button', { name: 'How to write a search' }));
  await twice('The first Pokémon on Search', page.locator('.results ul li button').first(), 'search');
  await twice('The fourth Pokémon on Search', page.locator('.results ul li button').nth(3));
  await page.goto(`${BASE}#/pokedex`);
  await page.waitForTimeout(1500);
  await twice('The first Pokémon on the Pokédex', page.locator('main ul li button').first(), 'pokedex');
  process.exitCode = shut > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

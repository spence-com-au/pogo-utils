// A pill that holds one number or one level grows while it is in use and shrinks as it is left. On a phone that moves
// the buttons under the box in the middle of a press, so the press does nothing. With a mouse the pill's ✕ slides out
// from under the pointer. Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
// Finishes within 60 s. With --fixed it puts the suggested fix in the page first, and should then exit 0.
import { BASE, open, SYN } from '../harness/h.mjs';

const FIX = `
  .pill:not(:hover, :focus-within) .bounds.shut > .dash {
    position: static !important; width: auto !important; height: auto !important;
    overflow: visible !important; clip-path: none !important; visibility: hidden !important;
  }
  @media (width <= 560px) { .pill .bounds.shut:has(select) { flex-direction: row !important; } }`;
const fixed = process.argv.includes('--fixed');
const site = `${BASE}#`;
let s;

const visit = async (page, q) => {
  await page.goto('about:blank');
  await page.goto(`${site}/search?q=${q}`);
  if (fixed) await page.addStyleTag({ content: FIX });
  await page.locator('.pills .pill').first().waitFor();
  await page.waitForTimeout(500);
};

try {
  let lost = 0;
  let tries = 0;

  for (const width of [390, 412]) {
    s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true, context: { viewport: { width, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] } });
    const { page } = s;
    const tap = async (what) => { const { x, y, width: w, height: h } = await what.boundingBox(); await page.touchscreen.tap(x + w / 2, y + h / 2); };

    for (const [text, q, change] of [
      ['shiny & buddy5, the level changed', 'A2_Tshiny_Rbuddylevel.5.5', async () => { const list = page.locator('.pills select').first(); await list.focus(); await list.selectOption({ index: 3 }); }],
      ['traded & year2020, the year changed', 'A2_Ttraded_Ryear.2020.2020', async () => { await tap(page.locator('.pills .bounds input').first()); await page.keyboard.press('Control+a'); await page.keyboard.type('2021'); }],
    ]) {
      // A year moves Copy at 390 pixels and not at 412, where only the level does.
      if (width === 412 && text.includes('year')) continue;
      await visit(page, q);
      await change();
      await page.waitForTimeout(300);
      await page.evaluate(() => navigator.clipboard.writeText('what was copied before'));
      const copy = page.locator('.output .copy');
      const from = Math.round((await copy.boundingBox()).y);
      await tap(copy);
      await page.waitForTimeout(300);
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      const missed = copied === 'what was copied before';
      tries += 1;
      lost += missed ? 1 : 0;
      console.log(`Phone, ${width} wide, ${text}: Copy went from ${from} to ${Math.round((await copy.boundingBox()).y)}; the first press ${missed ? 'did nothing' : `copied ${copied}`}`);
    }

    await s.close();
    s = undefined;
  }

  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/casual-300.json`, blockImages: true });
  const { page } = s;

  for (const [text, q] of [['year2020 & shiny', 'A2_Ryear.2020.2020_Tshiny'], ['0attack & shiny', 'A2_Rivattack.0.0_Tshiny']]) {
    for (const [side, dx, dy] of [['below', 0, 90], ['the right', 160, 2]]) {
      await page.mouse.move(640, 890);
      await visit(page, q);
      const pills = page.locator('.pills .pill');
      const before = await pills.count();
      const box = await pills.filter({ has: page.locator('.bounds') }).first().locator('.drop').boundingBox();
      const [x, y] = [box.x + box.width * 0.4, box.y + box.height / 2];
      await page.mouse.move(x + dx, y + dy);
      await page.mouse.move(x, y, { steps: 14 });
      await page.waitForTimeout(60);
      await page.mouse.down();
      await page.waitForTimeout(60);
      await page.mouse.up();
      await page.waitForTimeout(200);
      const missed = (await pills.count()) === before;
      tries += 1;
      lost += missed ? 1 : 0;
      console.log(`Mouse, ${text}, the ✕ pressed left of its middle, coming from ${side}: the pill ${missed ? 'stayed' : 'went'}`);
    }
  }

  console.log(`${lost} of ${tries} presses missed (want 0)`);
  process.exitCode = lost === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// On a phone, opens the settings panel in the top bar, then Search's sort list and its Group list, and taps beside each
// to put it away. The tap must do that and nothing else, as it does for the panel.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({
    route: 'search',
    exportFile: `${SYN}/typical-2000.json`,
    blockImages: true,
    context: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  });

  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(1200);

  /** The point of a card nearest to the open list and at least 12 px off it, or null where there is none. */
  const beside = (list) =>
    page.evaluate((list) => {
      const box = document.querySelector(list).getBoundingClientRect();
      let best = null;
      for (let y = 20; y < innerHeight - 10; y += 6) {
        for (let x = 20; x < innerWidth - 10; x += 6) {
          const off = Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
          if (off < 12 || (best && off >= best.off)) continue;
          const under = document.elementsFromPoint(x, y).find((one) => !one.classList.contains('menu-behind'));
          if (under?.closest('.results ul > li button')) best = { x, y, off };
        }
      }
      return best;
    }, list);

  /** What the page shows: the heading over the results, and the name in an open window. */
  const shown = () =>
    page.evaluate(() => ({
      heading: document.querySelector('.results h2')?.innerText.replace(/\s+/g, ' ').trim(),
      group: [...document.querySelectorAll('.results h3, .results .standin, .results .back')].filter((e) => e.getClientRects().length).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).join(' '),
      window: document.querySelector('dialog[open] h2')?.innerText ?? null,
    }));

  let through = 0;

  async function check(what, openIt, list, picture) {
    await page.evaluate(() => scrollTo(0, 0));
    await openIt();
    await page.waitForTimeout(500);
    const spot = await beside(list);
    if (!spot) throw new Error(`No card can be seen beside: ${what}`);
    const before = await shown();
    if (picture) await s.shot(`${picture}-before`);
    await page.touchscreen.tap(spot.x, spot.y);
    await page.waitForTimeout(700);
    const after = await shown();
    if (picture) await s.shot(`${picture}-after`);
    const gone = !(await page.locator(list).isVisible().catch(() => false));
    const opened = after.window !== null || after.group !== before.group || after.heading !== before.heading;
    if (opened) through++;
    console.log(
      `${what}: a tap ${Math.round(spot.off)} px beside it, at ${spot.x},${spot.y}, ${gone ? 'shut it' : 'left it open'} and ` +
        `${opened ? `opened ${after.window ?? `the group "${after.heading}"`}, which was under the finger` : 'did nothing else'} (want nothing else)`,
    );
    if (after.window !== null) {
      await page.locator('dialog[open]').getByRole('button', { name: /^close/i }).first().tap();
      await page.waitForTimeout(400);
    }
  }

  await check('The settings panel', () => page.locator('.menu.settings .menu-toggle').tap(), '#settings-panel');

  await check('The sort list, behind +', () => page.locator('.add-key').tap(), '#sortOrders');

  await check(
    'The Group list, with Species ticked',
    async () => {
      await page.locator('.group-by').tap();
      await page.locator('#groupFields label', { hasText: /^Species/ }).first().tap();
      await page.waitForTimeout(700);
    },
    '#groupFields',
    'hands-tap-beside-list',
  );

  console.log(`${through} of 3 taps that shut a list went through to a card under it (want 0)`);
  process.exitCode = through > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

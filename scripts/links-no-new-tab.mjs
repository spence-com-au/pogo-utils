// A species on the Pokédex and a place on the Map each have an address, but Ctrl and a click opens them in the same tab
// and a middle click does nothing. Exits 1 while that is so, 0 once it is gone, 2 if a step could not be done.
import { BASE, open } from '../harness/h.mjs';

const THINGS = [
  ['Pikachu on the Pokédex', 'pokedex?q=pikachu', 'ul.grid li:not([hidden]) button.tile, ul.grid li:not([hidden]) a.tile'],
  ['Hibiya Park on the Map', 'map?q=hibiya', '#sidebar .route:not(.hidden) .name'],

  // The tabs at the top are links, to show the check can see one open.
  ['The Search tab', 'events', '.topnav a[href*="search"]', true],
];
let s;

try {
  s = await open({ size: 'desktop', route: 'events', blockImages: true });

  const { page, context } = s;
  let stuck = 0;
  let control = 0;

  for (const [name, route, selector, isLink] of THINGS) {
    for (const [how, options] of [['Ctrl and a click', { modifiers: ['Control'] }], ['A middle click', { button: 'middle' }]]) {
      await page.goto('about:blank');
      await page.goto(`${BASE}#/${route}`);
      await page.locator(selector).first().waitFor({ state: 'visible', timeout: 8000 });
      await page.waitForTimeout(400);

      const [tabs, address] = [context.pages().length, page.url()];

      await page.locator(selector).first().click({ ...options, timeout: 4000 });
      await page.waitForTimeout(600);

      const opened = context.pages().length - tabs;
      const moved = page.url() !== address;

      if (isLink) {
        control += opened;
      } else {
        stuck += opened === 0 ? 1 : 0;
      }

      console.log(`${name}: ${how} opened ${opened} new tab${opened === 1 ? '' : 's'}${moved ? `, and this tab went to ${page.url().split('/#')[1]}` : ''}`);
      await Promise.all(context.pages().slice(tabs).map((one) => one.close()));
    }
  }

  if (control !== 2) {
    throw new Error('A real link opened no new tab either, so the check cannot tell');
  }

  console.log(`Presses that opened no new tab: ${stuck} of 4 (want 0)`);
  process.exitCode = stuck > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

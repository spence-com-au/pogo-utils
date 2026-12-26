// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Opens the Map in the light and the dark theme and works out how far a route's line stands out from the map under it.
// The background map is OpenStreetMap's, which is light in both themes: its land is #f2efe9 and its water #aad3df.
import { open } from '../harness/h.mjs';

/** Streets, land and water in OpenStreetMap's colours, so that its server is not asked for any. */
const TILE = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
  <path fill="#f2efe9" d="M0 0h256v256H0z" />
  <path fill="#c8e6c0" d="M20 20h71v60H20z" />
  <path fill="none" stroke="#fff" stroke-width="4" d="M40 0l21 150M110 0l20 150M200 0l20 150M0 110L256 60" />
  <path fill="none" stroke="#fcd6a4" stroke-width="7" d="M0 61L256 91" />
  <path fill="#aad3df" d="M0 150l61-10 60 30 60-20 75 25v81H0z" />
</svg>`;
const GROUNDS = { land: [242, 239, 233], water: [170, 211, 223] };
let s;
const worst = {};

const light = ([r, g, b]) =>
  [r, g, b].map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const apart = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

try {
  for (const scheme of ['light', 'dark']) {
    s = await open({ size: 'desktop', scheme, route: 'map' });
    const { page } = s;
    page.setDefaultTimeout(6000);
    await s.context.route('https://*.tile.openstreetmap.org/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: TILE }));
    await page.reload();
    await page.locator('.continent', { hasText: 'North America' }).click();
    await page.locator('.country', { hasText: /united states/i }).click();
    await page.locator('.route', { hasText: 'Central Park' }).first().click();
    await page.waitForTimeout(1500);
    // A press on the open map puts the popup and the choice away and leaves the map where it is.
    await page.locator('.leaflet-container').click({ position: { x: 60, y: 620 } });
    await page.waitForTimeout(700);

    const { lines, filter } = await page.evaluate(() => ({
      lines: [...document.querySelectorAll('.leaflet-overlay-pane path')].map((one) => getComputedStyle(one)).filter((one) => one.fill === 'none').map((one) => ({ colour: one.stroke.match(/[\d.]+/g).slice(0, 3).map(Number), opacity: Number(one.strokeOpacity), width: one.strokeWidth })),
      filter: getComputedStyle(document.querySelector('.leaflet-tile-pane')).filter,
    }));
    if (lines.length === 0) throw new Error('No route is drawn');
    const kinds = Map.groupBy(lines, ({ colour }) => colour.join());
    const [most] = [...kinds.values()].sort((a, b) => b.length - a.length);
    const [{ colour, opacity, width }] = most;

    worst[scheme] = {};
    for (const [ground, under] of Object.entries(GROUNDS)) {
      worst[scheme][ground] = apart(colour.map((v, i) => v * opacity + under[i] * (1 - opacity)), under);
    }
    console.log(`${scheme}: ${most.length} of ${lines.length} routes are lines of ${width} in rgb(${colour.join(', ')}) at ${Math.round(opacity * 100)}%, over a map ${filter === 'none' ? 'left as it is' : `under ${filter}`}.`);
    console.log(`  They stand ${worst[scheme].land.toFixed(2)} to 1 from its land and ${worst[scheme].water.toFixed(2)} to 1 from its water.`);
    await s.shot(`looks-dark-map-${scheme}`);
    await s.close();
    s = undefined;
  }

  const fainter = Object.keys(GROUNDS).filter((ground) => worst.dark[ground] < 0.9 * worst.light[ground]);
  console.log(`Grounds a route is harder to see on in the dark theme: ${fainter.join(', ') || 'none'} (want none)`);
  process.exitCode = fainter.length === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

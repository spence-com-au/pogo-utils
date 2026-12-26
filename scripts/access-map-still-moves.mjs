// With the system set to reduce motion, the Map still slides and zooms over about a quarter of a second, though the
// site drops its other movement.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'map', offlineExternal: true, context: { reducedMotion: 'reduce' } });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(1500);
  if (!(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches))) throw new Error('Reduced motion was not on');

  // How many places the map is drawn at, and how many frames it spends zooming, after a real press.
  const during = async (press) => {
    await page.evaluate(() => {
      const pane = document.querySelector('.leaflet-map-pane');
      const start = performance.now();
      const seen = [];
      let zooming = 0;
      window.__watched = new Promise((done) => {
        const look = () => {
          const at = getComputedStyle(pane).transform;
          if (seen.at(-1) !== at) seen.push(at);
          if (document.querySelector('.leaflet-zoom-anim')) zooming++;
          performance.now() - start < 1500 ? requestAnimationFrame(look) : done({ positions: seen.length, zooming });
        };
        requestAnimationFrame(look);
      });
    });
    await press();
    return page.evaluate(() => window.__watched);
  };

  const zoom = await during(() => page.locator('.leaflet-control-zoom-in').click());
  await page.locator('#map').focus();
  const slide = await during(() => page.keyboard.press('ArrowRight'));
  console.log(`Zoom in: ${zoom.zooming} frames of zooming. Right arrow: the map was drawn at ${slide.positions} places on its way.`);
  console.log('Wanted: no frames of zooming and at most 2 places, where it was and where it went.');
  process.exitCode = zoom.zooming > 1 || slide.positions > 2 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

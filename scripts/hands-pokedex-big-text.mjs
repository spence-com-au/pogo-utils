// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Loads each page on two phones with text at 200%, as Safari's "Aa" menu gives it, and looks for one that is wider than
// the screen. On the Pokédex it also says how much can be seen of the fourth column and of the buttons at the foot.
import { open, SYN } from '../harness/h.mjs';

const PAGES = ['events', 'map', 'search', 'battle', 'integrations', 'pokedex'];
const PHONES = [[390, 844], [360, 740]];
let s;

try {
  let wide = 0;
  s = await open({ size: 'phone', route: 'pokedex', exportFile: `${SYN}/typical-2000.json`, blockImages: true, context: { deviceScaleFactor: 2 } });
  const { page } = s;
  await page.waitForTimeout(2500); // the export is written down a moment after it is read

  /** How wide the page is, and how much of the last tile of the first row and of the round buttons is on the screen. */
  const look = (width, height) =>
    page.evaluate(([width, height]) => {
      const share = (one) => {
        const { left, right, top, bottom } = one.getBoundingClientRect();
        return Math.round((Math.max(0, Math.min(right, width) - left) / (right - left)) * (Math.max(0, Math.min(bottom, height) - top) / (bottom - top)) * 100);
      };
      const across = (one) => { const { left, right } = one.getBoundingClientRect(); return Math.round((Math.max(0, Math.min(right, width) - left) / (right - left)) * 100); };
      const tile = document.querySelectorAll('.tile')[3];
      const buttons = [...document.querySelectorAll('.actions .round')];
      return { needs: document.documentElement.scrollWidth, tile: tile ? across(tile) : null, buttons: buttons.length ? Math.min(...buttons.map(share)) : null };
    }, [width, height]);

  const say = (size, { needs, tile, buttons }) => `at ${size}% it is ${needs} px wide${tile === null ? '' : `, ${tile}% of the fourth column and ${buttons}% of the buttons at the foot in view`}`;
  const usual = await look(390, 844);
  console.log(`pokedex on a 390x844 screen: ${say(100, usual)}`);

  await page.addInitScript(() => {
    const add = () => {
      const style = document.createElement('style');
      style.textContent = 'html { -webkit-text-size-adjust: 200%; text-size-adjust: 200%; }';
      document.documentElement.append(style);
    };
    if (document.documentElement) add();
    else new MutationObserver((_, watcher) => { if (document.documentElement) { watcher.disconnect(); add(); } }).observe(document, { childList: true });
  });

  for (const [width, height] of PHONES) {
    await page.setViewportSize({ width, height });

    for (const route of PAGES) {
      await s.go(route);
      await page.reload();
      await page.waitForTimeout(route === 'pokedex' ? 2500 : 900);
      const seen = await look(width, height);
      if (seen.needs > width) wide++;
      if (route === 'pokedex') await s.shot(`hands-pokedex-big-text-${width}`);
      console.log(`${route} on a ${width}x${height} screen: ${say(200, seen)}`);
    }
  }

  console.log(`${wide} of ${PAGES.length * PHONES.length} are wider than the screen with text at 200% (want 0)`);
  process.exitCode = wide > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

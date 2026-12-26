// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Opens a Pokémon's details with the phone held sideways and looks at what can be read before any scrolling: is one
// line of its details in view, or half of one, to show that there are IVs, moves and the rest below?
import { open, SYN } from '../harness/h.mjs';

/** The part of the screen a browser leaves the page with the phone on its side. */
const PHONES = [[844, 390, 'iPhone 14, whole screen'], [750, 340, 'iPhone 14, Safari'], [667, 375, 'iPhone SE, whole screen'], [800, 360, 'Android, whole screen']];
let s;

try {
  let silent = 0;
  s = await open({ size: 'landscape', route: 'search', exportFile: `${SYN}/typical-2000.json`, blockImages: false, context: { deviceScaleFactor: 2 } });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(1200);
  await page.evaluate(() => document.querySelector('ul.mons > li button').scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  await page.locator('ul.mons > li button').first().tap();
  await page.locator('dialog.mon-detail[open]').waitFor();
  await page.waitForTimeout(1500);

  for (const [width, height, phone] of PHONES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);

    const seen = await page.evaluate(() => {
      const dialog = document.querySelector('dialog.mon-detail[open]');
      const scroller = [dialog, ...dialog.querySelectorAll('*')].find((one) => /auto|scroll/.test(getComputedStyle(one).overflowY) && one.scrollHeight > one.clientHeight + 4);
      if (scroller) scroller.scrollTop = 0;
      const foot = dialog.querySelector('.buttons').getBoundingClientRect();
      /** How much of the height of `one` can be seen above the row of buttons, from 0 to 1. */
      const share = (one) => { const { top, bottom } = one.getBoundingClientRect(); return Math.max(0, Math.min(bottom, foot.top) - top) / (bottom - top); };
      const lines = [...dialog.querySelectorAll('h3, dt')];
      return {
        name: Math.round(share(dialog.querySelector('h2')) * 100),
        lines: lines.filter((one) => share(one) > 0.3).length,
        all: lines.length,
        below: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
      };
    });

    if (seen.lines === 0 && seen.below > 0) silent++;
    if (width === 844) await s.shot('hands-details-sideways');
    console.log(`${width}x${height} (${phone}): ${seen.name}% of the name and ${seen.lines} of ${seen.all} lines and headings in view, ${seen.below} px more below${seen.lines === 0 ? ', and nothing shows it' : ''}`);
  }

  console.log(`${silent} of ${PHONES.length} phones show the picture alone (want 0)`);
  process.exitCode = silent > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

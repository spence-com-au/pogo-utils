// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Opens Tracks on a phone with its text enlarged, as Safari's "Aa" menu does it, and compares the line each
// event's name stands on with the bottom of its bar, and the name of each row with the row.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'events?view=tracks', context: { deviceScaleFactor: 2 } });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(1500);

  if (!(await page.locator('.tracks-scroll').isVisible().catch(() => false))) {
    await page.locator('.toolbar').getByText('Tracks', { exact: true }).tap();
    await page.waitForTimeout(800);
  }

  await page.evaluate(() => document.querySelector('.tracks-scroll').scrollIntoView({ block: 'start' }));
  let cutAt200 = 0;

  for (const size of [100, 130, 150, 175, 200]) {
    await page.evaluate((size) => { document.documentElement.style.setProperty('-webkit-text-size-adjust', `${size}%`); document.documentElement.style.setProperty('text-size-adjust', `${size}%`); }, size);
    await page.waitForTimeout(500);

    const { bars, cut, off, labels, over } = await page.evaluate(() => {
      const bars = [...document.querySelectorAll('.tracks-scroll .bar:not(.short)')].filter((bar) => bar.innerText.trim() !== '');
      /** How far under the bar's bottom edge the line its letters stand on is, so the feet of the letters are cut from 0 up. */
      const under = (bar) => {
        const foot = document.createElement('span');
        foot.style.cssText = 'display:inline-block;width:0;height:0';
        bar.prepend(foot);
        const by = foot.getBoundingClientRect().bottom - bar.getBoundingClientRect().bottom;
        foot.remove();
        return by;
      };
      const by = bars.map(under);
      const labels = [...document.querySelectorAll('.tracks-scroll .track-label')];
      const words = (label) => { const range = document.createRange(); range.selectNodeContents(label); return range.getBoundingClientRect(); };
      return {
        bars: bars.length,
        cut: by.filter((one) => one > 0.5).length,
        off: Math.round(Math.max(...by)),
        labels: labels.length,
        over: labels.filter((label) => words(label).height > label.getBoundingClientRect().height + 2).map((label) => label.innerText.trim()),
      };
    });

    if (size === 200) {
      cutAt200 = cut;
      await s.shot('hands-tracks-big-text');
    }

    if (size === 100) await s.shot('hands-tracks-usual-text');
    console.log(
      `Text at ${size}%: ${cut} of ${bars} names are cut off at the foot${cut ? `, the line they stand on being ${off} px under the edge of the bar` : ''}; ` +
        `${over.length} of ${labels} row names are taller than their row${over.length ? ` (${over.join(', ')})` : ''}`,
    );
  }

  console.log(`At 200%, ${cutAt200} names are cut (want 0)`);
  process.exitCode = cutAt200 > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

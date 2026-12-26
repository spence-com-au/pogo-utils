// Tracks on Events: how often a reader sees no date. First along the timeline on a phone, then down the page on a phone
// and on a computer. Exits 1 while a place with no date in sight is found, 0 once there is none, 2 if a step failed.
import { open } from '../harness/h.mjs';

const NOW = '2026-12-26T14:30:00+11:00';
let bad = 0;

for (const size of ['phone', 'desktop']) {
  let s;
  try {
    s = await open({ size, route: 'events', now: NOW, blockImages: true, offlineExternal: true });
    const { page } = s;
    page.setDefaultTimeout(8000);
    await page.locator('button').filter({ hasText: /^Tracks$/ }).first().click();
    await page.waitForSelector('.track-axis');
    await page.waitForTimeout(400);

    // Along the timeline: a date counts when its whole text is between the pinned names and the right edge.
    const along = await page.evaluate(async () => {
      const scroller = document.querySelector('.tracks-scroll');
      const label = document.querySelector('.track-label').getBoundingClientRect().right;
      const marks = [...document.querySelectorAll('.track-axis *')].filter((el) => !el.children.length && /\d/.test(el.textContent));
      let none = 0;
      let all = 0;
      for (let x = 0; x <= scroller.scrollWidth - scroller.clientWidth; x += 20) {
        scroller.scrollLeft = x;
        await new Promise(requestAnimationFrame);
        const edge = scroller.getBoundingClientRect().right;
        const range = document.createRange();
        const seen = marks.some((el) => { range.selectNodeContents(el); const r = range.getBoundingClientRect(); return r.left >= label - 1 && r.right <= edge + 1; });
        all += 1;
        none += seen ? 0 : 1;
      }
      scroller.scrollLeft = 0;
      return { none, all, label: Math.round(label), marks: marks.length };
    });

    // Down the page: the row of dates against the bar that stays at the top.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(400);
    const down = await page.evaluate(() => {
      const pinned = document.querySelector('.toolbar').getBoundingClientRect().bottom;
      const axis = document.querySelector('.track-axis').getBoundingClientRect();
      const rows = [...document.querySelectorAll('.track-label')].map((el) => el.getBoundingClientRect()).filter((r) => Math.min(r.bottom, innerHeight) - Math.max(r.top, pinned) > 12).length;
      return { scrolled: Math.round(scrollY), hidden: axis.bottom <= pinned + 6, rows };
    });

    console.log(`${size}: ${along.none} of ${along.all} places along the timeline show no whole date; at the foot of the page the dates are ${down.hidden ? 'out of sight' : 'in sight'} over ${down.rows} rows (scrolled ${down.scrolled} px)`);
    bad += (along.none > 0 ? 1 : 0) + (down.hidden ? 1 : 0);
    await s.shot(`lead-tracks-no-date-${size}`);
  } catch (error) {
    console.error('Could not run the check:', error);
    process.exitCode = 2;
  } finally {
    await s?.close();
  }
}

process.exitCode ??= bad ? 1 : 0;

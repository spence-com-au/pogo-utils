// Tracks on a phone, scrolled on a few weeks: the bars of events that began earlier are blank, since their names stay at
// their left ends, out of sight. A phone has no pointer to show the name with.
// Exits 1 while a bar with room for a name (60px or more of it in sight) shows none, 0 once each does, 2 if a step fails.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'events', now: '2026-12-26T10:35:00+11:00', blockImages: true });
  const { page } = s;
  await page.getByRole('button', { name: 'Tracks', exact: true }).tap();
  await page.waitForTimeout(500);

  const looks = await page.evaluate(() => {
    const scroller = document.querySelector('.tracks-scroll');
    const labels = document.querySelector('.track-label').getBoundingClientRect().width;

    return [0, 7, 14, 21, 28, 42].map((days) => {
      scroller.scrollLeft = days * 40;
      const box = scroller.getBoundingClientRect();
      const from = box.left + labels;
      const to = box.right;
      const blank = [];
      let shown = 0;

      for (const bar of document.querySelectorAll('.bar')) {
        const edge = bar.getBoundingClientRect();

        if (Math.min(edge.right, to) - Math.max(edge.left, from) < 60) {
          continue;
        }

        shown += 1;
        const range = document.createRange();
        range.selectNodeContents(bar);
        const name = range.getBoundingClientRect();

        if (Math.min(name.right, edge.right, to) - Math.max(name.left, from) < 20) {
          blank.push(bar.textContent.trim());
        }
      }

      return { days, shown, blank };
    });
  });

  for (const { days, shown, blank } of looks) {
    console.log(`${days} days on: ${blank.length} of ${shown} bars in sight show no name`);
  }

  const worst = looks.reduce((one, other) => (other.blank.length > one.blank.length ? other : one));
  console.log(`At ${worst.days} days on: ${worst.blank.join('; ')}`);
  console.log('Wanted: each bar shows its name in the part of it that is in sight.');

  await page.evaluate((days) => (document.querySelector('.tracks-scroll').scrollLeft = days * 40), worst.days);
  await page.evaluate(() => document.querySelector('.tracks-scroll').scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(200);
  await s.shot('others-tracks-names-gone');
  process.exitCode = worst.blank.length > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

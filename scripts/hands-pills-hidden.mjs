// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Puts an ordinary search of nine terms in the Search box on a phone and looks at the box from the outside: are some of
// the terms below its edge, and does anything show that there are more?
import { open, SYN } from '../harness/h.mjs';

/** What somebody clearing out storage by hand would type: the low appraisals, keeping what is worth keeping. */
const SEARCH = '0*,1*,2* & !shiny & !favorite & !legendary & !costume & !lucky & !shadow';
/** The part of the screen a browser leaves the page, with its own bars drawn. */
const PHONES = [[390, 664, 'iPhone 14, Safari'], [393, 659, 'iPhone 15, Safari'], [412, 732, 'Pixel, Chrome']];
let s;

try {
  s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/typical-2000.json`, blockImages: true, context: { deviceScaleFactor: 2 } });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(1200);
  await s.search(SEARCH);
  await page.waitForTimeout(500);
  let silent = 0;

  for (const [width, height, phone] of PHONES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);

    const { all, hidden, cut, faded } = await page.evaluate(() => {
      const box = document.querySelector('.output .pills');
      box.scrollTop = 0;
      const edge = box.getBoundingClientRect().top + box.clientTop + box.clientHeight;
      const style = getComputedStyle(box);
      const pills = [...box.querySelectorAll('.pill')].map((pill) => ({ name: pill.innerText.replace(/[✓✕–\s]+/g, ' ').trim(), ...pill.getBoundingClientRect().toJSON() }));
      return {
        all: pills.length,
        hidden: pills.filter((pill) => pill.top >= edge - 3).map((pill) => pill.name),
        cut: pills.some((pill) => pill.top < edge - 3 && pill.bottom > edge + 1),
        faded: style.maskImage !== 'none' || ['::before', '::after'].some((one) => getComputedStyle(box, one).content !== 'none'),
      };
    });
    const says = cut || faded;

    if (hidden.length > 0 && !says) silent++;
    if (width === 390) await s.shot('hands-pills-hidden');
    console.log(`${width}x${height} (${phone}): ${hidden.length} of ${all} terms are below the edge of the box${hidden.length ? `: ${hidden.join(', ')}. ${says ? 'A term cut in half shows it' : 'Nothing shows it'}` : ''}`);
  }

  // The whole of the search, as the box holds it once it is scrolled, for the picture.
  await page.setViewportSize({ width: 390, height: 664 });
  await page.waitForTimeout(300);
  await page.evaluate(() => (document.querySelector('.output .pills').scrollTop = 1e4));
  await page.waitForTimeout(300);
  await s.shot('hands-pills-hidden-scrolled');

  console.log(`${silent} of ${PHONES.length} phones hide terms and give no sign of it (want 0)`);
  process.exitCode = silent > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Opens the Map on phones of several heights and looks at the list of continents above the map: where some of them are
// below its edge, is there half a row, or anything else, to show it?
import { open } from '../harness/h.mjs';

/** The part of the screen a browser leaves the page, with its own bars drawn. */
const PHONES = [[360, 640, 'small Android'], [412, 732, 'Pixel, Chrome'], [384, 700, 'Galaxy, Chrome'], [390, 664, 'iPhone 14, Safari'], [375, 553, 'iPhone SE, Safari']];
let s;

try {
  let silent = 0;
  s = await open({ size: 'phone', route: 'map', blockImages: true, context: { deviceScaleFactor: 2 } });
  const { page } = s;
  await page.waitForTimeout(1800);

  for (const [width, height, phone] of PHONES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);

    const { seen, hidden, says } = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.continent')];
      let box = rows[0];
      while (!(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) {
        if (box === document.body) return { seen: rows.map((row) => row.innerText), hidden: [], says: true };
        box = box.parentElement;
      }
      box.scrollTop = 0;
      const edge = box.getBoundingClientRect().top + box.clientTop + box.clientHeight;
      const words = (row) => { const range = document.createRange(); range.selectNodeContents(row); return range.getBoundingClientRect(); };
      const name = (row) => row.innerText.replace(/[^\p{L} ]/gu, '').trim();
      const style = getComputedStyle(box);
      return {
        seen: rows.filter((row) => words(row).bottom <= edge + 2).map(name),
        hidden: rows.filter((row) => words(row).top >= edge - 3).map(name),
        says: rows.some((row) => words(row).top < edge - 3 && words(row).bottom > edge + 2) || style.maskImage !== 'none',
      };
    });

    if (hidden.length > 0 && !says) silent++;
    if (width === 360) await s.shot('hands-map-list-ends');
    console.log(`${width}x${height} (${phone}): ${seen.join(', ')}${hidden.length ? `; below the edge ${hidden.join(', ')} -> ${says ? 'half a row shows it' : 'nothing shows it'}` : says ? ' and half a row' : ''}`);
  }

  console.log(`${silent} of ${PHONES.length} phones hide a continent and give no sign of it (want 0)`);
  process.exitCode = silent > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

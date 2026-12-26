// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Opens the Pokédex's Regions sheet on a phone zoomed to 200%, and on one with larger text, and checks that it is no
// wider than the screen, that its heading keeps clear of the count beside it and that the names stay off the pictures.
import { open, SYN } from '../harness/h.mjs';

/** A phone at 200% page zoom lays the page out at half its width. Text size is what Safari's "Aa" menu changes. */
const PHONES = [[195, 422, 100, '390 px phone at 200% page zoom'], [215, 466, 100, '430 px phone at 200% page zoom'], [360, 740, 130, '360 px phone, text at 130%'], [390, 844, 150, '390 px phone, text at 150%'], [390, 844, 100, '390 px phone as it comes']];
let s;

try {
  let wrong = 0;
  s = await open({ size: 'phone', route: 'pokedex', exportFile: `${SYN}/typical-2000.json`, context: { deviceScaleFactor: 2 } });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(1200);
  await page.locator('.round.regions').tap();
  await page.locator('dialog.regionlist[open]').waitFor();
  await page.waitForTimeout(1500);

  for (const [width, height, size, phone] of PHONES) {
    await page.setViewportSize({ width, height });
    await page.evaluate((size) => { for (const name of ['-webkit-text-size-adjust', 'text-size-adjust']) document.documentElement.style.setProperty(name, `${size}%`); }, size);
    await page.waitForTimeout(500);

    const { needs, has, gap, over } = await page.evaluate(() => {
      const sheet = document.querySelector('dialog.regionlist');
      const words = (one) => { const range = document.createRange(); range.selectNodeContents(one); return range.getBoundingClientRect(); };
      const head = sheet.querySelector('.listhead');
      // Where the light part of a card gives way to the picture, at the height of the name: its slanted edge runs from
      // 22% of the picture's width at the top to nothing at the foot.
      const over = [...sheet.querySelectorAll('.regioncard')].filter((card) => {
        const art = card.querySelector('.art').getBoundingClientRect();
        const name = words(card.querySelector('.name'));
        const slant = art.left + art.width * 0.22 * (1 - (name.bottom - art.top) / art.height);
        return name.right > slant + 4;
      }).length;
      const title = words(head.querySelector('h2'));
      const count = words(head.querySelector('p'));
      return { needs: sheet.scrollWidth, has: sheet.clientWidth, gap: count.top >= title.bottom - 4 ? null : Math.round(count.left - title.right), over };
    });

    const bad = needs > has + 1 || (gap !== null && gap < 6) || over > 0;
    if (bad) wrong++;
    if (width === 195) await s.shot('hands-regions-zoomed');
    if (size === 130) await s.shot('hands-regions-text-130');
    console.log(`${phone}: the sheet is ${needs} px wide on a ${has} px screen, ${gap === null ? '"Registered" is on a line of its own' : `${gap} px between "Pokédex" and "Registered"`}, ${over} of 10 names run onto their picture -> ${bad ? 'does not fit' : 'fine'}`);
  }

  console.log(`${wrong} of ${PHONES.length} do not fit (want 0)`);
  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Opens the Pokédex at the widths of common phones and looks at the row of tabs under the heading: where some of them
// are off the right-hand side, is there anything to show that the row goes on?
import { open, SYN } from '../harness/h.mjs';

/** Width, height and a phone of that size. */
const PHONES = [
  [375, 667, 'iPhone SE, 12 mini, 13 mini'],
  [360, 640, 'small Android'],
  [390, 844, 'iPhone 14'],
  [412, 915, 'Pixel, Galaxy'],
];
/** How much of a tab has to be in view before a reader could take it for one. */
const ENOUGH = 10;
let s;

try {
  let silent = 0;
  s = await open({ size: 'phone', route: 'pokedex', exportFile: `${SYN}/typical-2000.json`, blockImages: true, context: { deviceScaleFactor: 2 } });
  const { page } = s;
  await page.waitForTimeout(1500);

  for (const [width, height, phone] of PHONES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);

    const { tabs, faded } = await page.evaluate(() => {
      const row = document.querySelector('.modes');
      const style = getComputedStyle(row);
      const edge = Math.min(innerWidth, row.getBoundingClientRect().right);

      return {
        faded: style.maskImage !== 'none' || style.webkitMaskImage !== 'none' || ['::before', '::after'].some((one) => getComputedStyle(row, one).content !== 'none'),
        tabs: [...row.querySelectorAll('.mode')].map((tab) => {
          const { left, right } = tab.getBoundingClientRect();
          return { name: tab.innerText.trim(), left: Math.round(left), width: Math.round(right - left), seen: Math.round(Math.max(0, Math.min(right, edge) - Math.max(0, left))) };
        }),
      };
    });

    const hidden = tabs.filter((tab) => tab.seen === 0).map((tab) => tab.name);
    const cut = tabs.find((tab) => tab.seen > 0 && tab.seen < tab.width - 1);
    const says = faded || (cut !== undefined && cut.seen >= ENOUGH);

    if (hidden.length > 0 && !says) silent++;
    if (width === 375) await s.shot('hands-tabs-end-neatly');
    console.log(
      `${width} px (${phone}): in view ${tabs.filter((tab) => tab.seen >= tab.width - 1).map((tab) => tab.name).join(', ')}; ` +
        `cut ${cut ? `${cut.name}, ${cut.seen} of its ${cut.width} px showing` : 'none'}; out of sight ${hidden.join(', ') || 'none'} -> ${hidden.length === 0 || says ? 'fine' : 'nothing shows that there are more'}`,
    );
  }

  console.log(`${silent} of ${PHONES.length} phones hide tabs and give no sign of it (want 0)`);
  process.exitCode = silent > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

// The ring that shows where the keyboard is, is cut off above and below the tabs at the top of every page.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'events', offlineExternal: true });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(800);

  const REACH = 5;
  const sides = async (at) => {
    const box = await at.boundingBox();
    const clip = { x: Math.max(0, box.x - REACH), y: Math.max(0, box.y - REACH), width: box.width + 2 * REACH, height: box.height + 2 * REACH };
    const off = (await page.screenshot({ clip })).toString('base64');
    await at.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(200);
    const on = (await page.screenshot({ clip })).toString('base64');
    const share = await page.evaluate(async ({ off, on, inner }) => {
      const read = async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      };
      const [a, b] = [await read(off), await read(on)];
      const { width, height } = a;
      const changed = (x, y) => {
        const i = (y * width + x) * 4;
        return Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 90;
      };
      // Along each side, the share of its length with any of the ring within REACH of the edge, in or out.
      const along = (length, depth, at) => {
        let hit = 0;
        for (let i = 8; i < length - 8; i++) if (Array.from({ length: depth }, (_, d) => d).some((d) => at(i, d))) hit++;
        return Math.round((hit / Math.max(1, length - 16)) * 100);
      };
      const deep = inner * 2;
      return {
        top: along(width, deep, (i, d) => changed(i, d)),
        bottom: along(width, deep, (i, d) => changed(i, height - 1 - d)),
        left: along(height, deep, (i, d) => changed(d, i)),
        right: along(height, deep, (i, d) => changed(width - 1 - d, i)),
      };
    }, { off, on, inner: REACH });
    return share;
  };

  const tab = await sides(page.locator('.topnav a.tab', { hasText: 'Search' }));
  await s.shot('access-top-tab-ring', { clip: { x: 0, y: 0, width: 800, height: 70 } });
  const bell = await sides(page.locator('.menu.notices .menu-toggle'));

  const say = (share) => Object.entries(share).map(([side, part]) => `${side} ${part}%`).join(', ');
  console.log(`How much of each side of the ring shows. The Search tab: ${say(tab)}. The bell beside the tabs: ${say(bell)}.`);
  console.log('Wanted: all four sides of the ring round a tab.');
  if (tab.left < 50 && tab.right < 50) throw new Error('No ring was seen at all, so the tab did not take the focus by keyboard');
  process.exitCode = Object.values(tab).every((part) => part >= 80) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

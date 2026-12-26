// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Looks at the lower left corner of the card that holds the Search box, in both themes, at the top of the page and with
// the results scrolled under it. Is its shadow there beside the card and gone from under it, and is its lower edge drawn?
import { open, SYN } from '../harness/h.mjs';

let s;
let cut = 0;
let asked = 0;

try {
  for (const scheme of ['light', 'dark']) {
    s = await open({ size: 'desktop', scheme, route: 'search', exportFile: `${SYN}/casual-300.json`, context: { deviceScaleFactor: 2 } });
    const { page } = s;
    page.setDefaultTimeout(6000);
    await page.waitForTimeout(1200);

    for (const [when, down] of [['at the top of the page', 0], ['scrolled down', 900]]) {
      await page.evaluate((y) => window.scrollTo(0, y), down);
      await page.mouse.move(5, 5);
      await page.waitForTimeout(500);

      const box = await page.locator('.output').boundingBox();
      const png = (await page.screenshot({ animations: 'disabled' })).toString('base64');
      const seen = await page.evaluate(async ([png, box]) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const canvas = new OffscreenCanvas(image.width, image.height);
        const pen = canvas.getContext('2d');
        pen.drawImage(image, 0, 0);
        const at = (x, y) => [...pen.getImageData(Math.round(x * 2), Math.round(y * 2), 1, 1).data].slice(0, 3);
        const off = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0);
        const [left, foot] = [box.x, box.y + box.height];
        const ground = at(left - 60, foot);
        // The colour of the line down the side, clear of the round corners, and how near the foot comes to it anywhere.
        const line = at(left + 0.25, foot - 40);
        return {
          beside: off(at(left - 4, foot - 16), ground),
          corner: off(at(left - 4, foot + 5), ground),
          // Between the round corner and the first column of results, so that the page is what lies under it when scrolled.
          under: off(at(left + 14, foot + 5), ground),
          lined: [-2, -1.5, -1, -0.5, 0, 0.5].some((dy) => off(at(left + 200, foot + dy), line) <= 6),
          head: [-0.5, 0, 0.5, 1].some((dy) => off(at(left + 200, box.y + dy), line) <= 6),
        };
      }, [png, box]);

      asked += 1;
      const shadow = seen.beside > 6 && seen.under < seen.beside / 3;
      const edge = !seen.lined;
      cut += shadow || edge ? 1 : 0;
      console.log(`${scheme}, ${when}: the shadow darkens the page by ${seen.beside} beside the card, ${seen.corner} past its corner and ${seen.under} under it.`);
      console.log(`  ${shadow ? 'The shadow stops at the corner. ' : ''}The line round the card is ${seen.head ? 'there' : 'missing'} along its top and ${edge ? 'missing' : 'there'} along its foot.`);
      await s.shot(`looks-search-card-shadow-${scheme}-${down === 0 ? 'top' : 'down'}`, {
        clip: { x: box.x - 34, y: box.y + box.height - 60, width: 330, height: 100 },
      });
    }
    await s.close();
    s = undefined;
  }

  console.log(`Views in which the card is cut off at its foot: ${cut} of ${asked} (want 0)`);
  process.exitCode = cut === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

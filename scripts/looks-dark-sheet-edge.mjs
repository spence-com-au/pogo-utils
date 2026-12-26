// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Opens three of the Pokédex's sheets in the light and the dark theme and compares the sheet's ground with the dimmed page
// right beside it, down both sides. Where the two are all but the same, nothing shows where the sheet ends.
import { createRequire } from 'node:module';
import { open, SYN } from '../harness/h.mjs';

/** The least contrast at which a side is seen at a glance. The light theme's sheets stand 2.3 to 1 from the page. */
const LEAST = 1.4;
const SHEETS = [['Search', '.round.search'], ['Regions', '.round.regions'], ['PGSharp', '.round[aria-label="PGSharp filters"]']];
let s;
let lost = 0;

try {
  for (const scheme of ['light', 'dark']) {
    s = await open({ size: 'desktop', scheme, route: 'pokedex', exportFile: `${SYN}/casual-300.json` });
    const { page } = s;
    page.setDefaultTimeout(6000);
    await page.waitForTimeout(1500);

    for (const [name, button] of SHEETS) {
      await page.locator(button).click();
      await page.waitForTimeout(700);
      const box = await page.locator('dialog.sheet[open]').boundingBox();
      const shot = await s.page.screenshot({ animations: 'disabled' });
      await s.shot(`looks-dark-sheet-edge-${name.toLowerCase()}-${scheme}`);

      const contrast = await page.evaluate(async ([png, box]) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const canvas = new OffscreenCanvas(image.width, image.height);
        const pen = canvas.getContext('2d');
        pen.drawImage(image, 0, 0);
        const light = (x, y) => {
          const [r, g, b] = [...pen.getImageData(Math.round(x), Math.round(y), 1, 1).data].map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const seen = [];
        // Past the round corner, and down to the foot: the page 7 px outside each side against the next few pixels in,
        // whichever stands out most, so that a line round the sheet would count as well as a ground of its own.
        for (let y = box.y + 40; y < Math.min(image.height, box.y + box.height) - 6; y += 6) {
          for (const [side, way] of [[box.x, 1], [box.x + box.width - 1, -1]]) {
            const page = light(side - 7 * way, y);
            const most = [-1, 0, 1, 2, 3, 4, 5].map((x) => light(side + x * way, y)).map((one) => (Math.max(one, page) + 0.05) / (Math.min(one, page) + 0.05));
            seen.push(Math.max(...most));
          }
        }
        return seen.sort((a, b) => a - b)[seen.length >> 1];
      }, [shot.toString('base64'), box]);

      const gone = contrast < LEAST;
      console.log(`${scheme}: the ${name} sheet and the page beside it are ${contrast.toFixed(2)} to 1 apart${gone ? ', so its sides cannot be seen' : ''} (want ${LEAST} or more)`);
      lost += gone ? 1 : 0;
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }
    await s.close();
    s = undefined;
  }

  process.exitCode = lost === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

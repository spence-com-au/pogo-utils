// On a slow connection, step to the next Pokémon in the details: its name, CP and facts change at once, but the picture
// stays the last Pokémon's until the new one has loaded. Exits 1 while it does, 0 once the old picture goes at the step,
// 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'search?o=number', exportFile: `${SYN}/three.json` });
  s.page.setDefaultTimeout(10_000);

  // Hold Charmander's picture back for five seconds, then load the page again with nothing kept.
  await s.context.route(/pm4\.(s\.)?icon\.png/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    await route.continue().catch(() => {});
  });
  await s.page.reload();
  await s.page.waitForSelector('ul.mons > li img');
  await s.page.waitForTimeout(800);
  await s.page.locator('ul.mons > li button').first().tap();
  await s.page.waitForSelector('dialog.mon-detail[open]');
  await s.page.waitForTimeout(800);

  const name = () => s.page.locator('#monName').innerText();
  const picture = async () => (await s.page.locator('dialog.mon-detail .portrait').screenshot({ animations: 'disabled' })).toString('base64');

  // How many pixels in the middle of the picture are not the plain background, and how many of those two pictures share.
  const compare = (one, two) =>
    s.page.evaluate(
      async ([a, b]) => {
        const read = async (data) => {
          const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          const context = canvas.getContext('2d');

          context.drawImage(bitmap, 0, 0);

          return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
        };
        const [first, second] = [await read(a), await read(b)];
        let drawn = 0;
        let kept = 0;

        for (let i = 0; i < Math.min(first.length, second.length); i += 4) {
          if (Math.abs(first[i] - first[0]) + Math.abs(first[i + 1] - first[1]) + Math.abs(first[i + 2] - first[2]) > 60) {
            drawn += 1;
            kept += Math.abs(first[i] - second[i]) + Math.abs(first[i + 1] - second[i + 1]) + Math.abs(first[i + 2] - second[i + 2]) < 12 ? 1 : 0;
          }
        }

        return { drawn, kept };
      },
      [one, two],
    );

  const [firstName, firstPicture] = [await name(), await picture()];

  await s.page.locator('dialog.mon-detail .next').tap();
  await s.page.waitForTimeout(700);

  const [nextName, nextPicture] = [await name(), await picture()];

  await s.shot('cards-stale-picture');

  const { drawn, kept } = await compare(firstPicture, nextPicture);

  if (drawn < 500 || nextName === firstName) {
    throw new Error(`the first picture did not load (${drawn} pixels) or the step did not land (${nextName})`);
  }

  const share = Math.round((100 * kept) / drawn);

  console.log(`The first name: ${firstName}. A step on, before its picture has come: ${nextName}.`);
  console.log(`${share}% of ${firstName}'s picture is still drawn over the name ${nextName} (want about 0%).`);
  process.exitCode = share > 50 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

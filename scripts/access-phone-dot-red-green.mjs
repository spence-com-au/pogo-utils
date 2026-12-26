// Only a red or a green dot on the phone button says whether a phone is connected. To a reader who does not tell red
// from green the two look alike.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open } from '../harness/h.mjs';

const KINDS = ['deuteranopia', 'protanopia', 'achromatopsia'];
let s;

try {
  s = await open({ size: 'desktop', route: 'events', offlineExternal: true, context: { deviceScaleFactor: 2 } });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(800);
  const cdp = await page.context().newCDPSession(page);
  const button = page.locator('.menu.phone .menu-toggle');
  const box = await button.boundingBox();

  const look = async (state) => {
    await page.evaluate(() => document.activeElement?.blur());
    await page.mouse.move(400, 700);
    const seen = {};
    for (const type of KINDS) {
      await cdp.send('Emulation.setEmulatedVisionDeficiency', { type });
      await page.waitForTimeout(150);
      seen[type] = (await page.screenshot({ clip: box })).toString('base64');
      if (type === 'deuteranopia') await s.shot(`access-dot-${state}`, { clip: { x: box.x - 60, y: 0, width: 160, height: 52 } });
    }
    await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'none' });
    return { seen, label: await button.getAttribute('aria-label') };
  };

  const without = await look('no-phone');
  await button.click();
  await page.getByRole('button', { name: /demo phone/i }).click();
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const held = await look('phone-held');
  if (without.label === held.label) throw new Error(`The demo phone was not connected: ${held.label}`);

  let alike = 0;
  for (const type of KINDS) {
    // How many of the button's pixels differ enough between the two states to be seen: 3:1, as for any icon.
    const found = await page.evaluate(async ([a, b]) => {
      const read = async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      const lum = (d, i) => 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
      const [one, two] = [await read(a), await read(b)];
      let clear = 0;
      let most = 1;
      for (let i = 0; i < one.length; i += 4) {
        const [hi, lo] = [lum(one, i), lum(two, i)].sort((x, y) => y - x);
        const ratio = (hi + 0.05) / (lo + 0.05);
        most = Math.max(most, ratio);
        if (ratio >= 3) clear++;
      }
      return { clear, most: Math.round(most * 100) / 100 };
    }, [without.seen[type], held.seen[type]]);
    if (found.clear < 8) alike++;
    console.log(`${type}: at most ${found.most}:1 between the button with no phone and with one; ${found.clear} pixels differ by 3:1`);
  }

  console.log(`Labels: "${without.label}" and "${held.label}". Alike in ${alike} of ${KINDS.length} views. Wanted: none.`);
  process.exitCode = alike === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

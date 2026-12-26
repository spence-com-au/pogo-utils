// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// In the dark theme "Import" and "Mark what you have" are see-through, so the Pokémon scrolling under them show behind
// their words. Measured as the contrast of the words' colour against what is drawn behind them.
import { open } from '../harness/h.mjs';

const luminance = ([r, g, b]) => {
  const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));

  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
};
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);

  return (x + 0.05) / (y + 0.05);
};

let s;

try {
  s = await open({ size: 'phone', route: 'pokedex?m=shiny', scheme: 'dark' });

  const { page, context } = s;

  // Every shiny marked, so that the grid holds pictures rather than empty tiles.
  await page.evaluate(() =>
    localStorage.setItem('pogo-utils:pokedex:marks:shiny', JSON.stringify(Array.from({ length: 151 }, (_, i) => String(i + 1)))),
  );
  await page.reload();
  await page.waitForTimeout(4000);

  const button = page.getByRole('button', { name: 'Mark what you have' });
  const colour = await button.evaluate((one) => getComputedStyle(one).color.match(/\d+/g).slice(0, 3).map(Number));
  const reader = await context.newPage();
  let worst = Infinity;
  let at = 0;

  await page.addStyleTag({ content: '.marking button { color: transparent !important; }' });

  for (let top = 0; top <= 1200; top += 60) {
    await page.evaluate((y) => window.scrollTo(0, y), top);
    await page.waitForTimeout(120);

    const box = await button.boundingBox();
    const clip = { x: box.x + 18, y: box.y + 10, width: box.width - 36, height: box.height - 20 };
    const png = (await page.screenshot({ clip, animations: 'disabled' })).toString('base64');
    const pixels = await reader.evaluate(async (data) => {
      const image = new Image();

      image.src = `data:image/png;base64,${data}`;
      await image.decode();

      const canvas = new OffscreenCanvas(image.width, image.height);
      const pen = canvas.getContext('2d');

      pen.drawImage(image, 0, 0);

      const { data: all } = pen.getImageData(0, 0, image.width, image.height);
      const out = [];

      for (let i = 0; i < all.length; i += 4) {
        out.push([all[i], all[i + 1], all[i + 2]]);
      }

      return out;
    }, png);

    // The twentieth worst of a hundred, so that a stray pixel does not decide it.
    const ranked = pixels.map((pixel) => contrast(colour, pixel)).sort((a, b) => a - b);
    const low = ranked[Math.floor(ranked.length * 0.1)];

    if (low < worst) {
      [worst, at] = [low, top];
    }
  }

  await page.addStyleTag({ content: '.marking button { color: revert-layer !important; }' });
  await page.evaluate((y) => window.scrollTo(0, y), at);
  await page.reload();
  await page.waitForTimeout(2500);
  await page.evaluate((y) => window.scrollTo(0, y), at);
  await page.waitForTimeout(400);
  await s.shot('pokedex-dark-buttons-see-through');
  console.log(
    `Dark theme, words of "Mark what you have" in rgb(${colour}). Lowest contrast over a tenth of what is behind them, ` +
      `scrolled to ${at}: ${worst.toFixed(1)}:1 (want 4.5:1 or more)`,
  );
  process.exitCode = worst < 4.5 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

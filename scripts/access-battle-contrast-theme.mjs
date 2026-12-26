// In a contrast theme, Battle draws a shield or a Poké Ball that is left just as it draws one that is used, and no HP
// bar at all.
//
// The demo battle takes about a minute to reach a fight, so this puts the markup `SideOf` in src/pages/battle.tsx draws
// into the page, for the page's own stylesheet to draw: once with everything left and once with nothing.
//
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'battle', scheme: 'dark', offlineExternal: true });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(800);

  await page.evaluate(() => {
    const dots = (kind, of, on) => `<span class="${kind}" role="img">${Array.from({ length: of }, (_, i) => `<i class="${i < on ? 'on' : ''}"></i>`).join('')}</span>`;
    const side = (id, hp, shields, balls) => `<div class="side" id="${id}"><h3>${id}</h3><div class="hp"><span style="width: ${hp}%"></span></div><p class="strength"><span>${hp}%</span>${dots('shields', 2, shields)}${dots('balls', 3, balls)}</p></div>`;
    const panel = document.createElement('div');
    panel.className = 'panel';
    panel.innerHTML = `<div class="sides">${side('all-left', 80, 2, 3)}${side('none-left', 0, 0, 0)}</div>`;
    document.querySelector('main').append(panel);
  });
  await page.locator('#all-left').scrollIntoViewIfNeeded();

  // How differently two parts are drawn: the share of their pixels that differ clearly.
  const differ = async (a, b) => {
    const shots = [];
    for (const at of [a, b]) {
      const box = await page.locator(at).boundingBox();
      shots.push((await page.screenshot({ clip: { ...box, width: Math.max(1, Math.floor(box.width)), height: Math.max(1, Math.floor(box.height)) } })).toString('base64'));
    }
    return page.evaluate(async (shots) => {
      const [one, two] = await Promise.all(
        shots.map(async (data) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
          const context = canvas.getContext('2d');
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height).data;
        }),
      );
      let unlike = 0;
      for (let i = 0; i < Math.min(one.length, two.length); i += 4) if (Math.abs(one[i] - two[i]) + Math.abs(one[i + 1] - two[i + 1]) + Math.abs(one[i + 2] - two[i + 2]) > 90) unlike++;
      return Math.round((unlike / (one.length / 4)) * 100);
    }, shots);
  };
  const PARTS = { shields: '.shields', 'Poké Balls': '.balls', 'HP bar': '.hp' };
  const measure = async () => {
    const found = {};
    for (const [name, at] of Object.entries(PARTS)) found[name] = await differ(`#all-left ${at}`, `#none-left ${at}`);
    return found;
  };

  const plain = await measure();
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' });
  await page.waitForTimeout(300);
  const themed = await measure();
  await s.shot('access-battle-contrast-dots', { clip: await page.locator('.panel').last().boundingBox() });

  if (Object.values(plain).some((share) => share < 10)) throw new Error(`Not told apart in the site's own colours either: ${JSON.stringify(plain)}`);
  const lost = Object.entries(themed).filter(([, share]) => share < 5).map(([name]) => name);
  console.log('Share of pixels that differ between all left and none left, in the site’s colours:', plain);
  console.log('In a contrast theme:', themed);
  console.log(`Drawn the same with all left and none left: ${lost.join(', ') || 'nothing'}. Wanted: nothing.`);
  process.exitCode = lost.length === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

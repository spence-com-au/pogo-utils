// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// Opens Group on Search and ticks five fields straight down the list, each where its box stood as the list opened. The
// list must stay where it is, and all five presses must land on it.
import { open, SYN } from '../harness/h.mjs';

const WANT = ['Species', 'Form', 'Costume', 'Shiny', 'Gender'];
let s;

try {
  // `node looks-group-list-slides.mjs /path/to/PGSStats.json` tries another export; `SIZE=tablet` another window.
  s = await open({ size: process.env.SIZE ?? 'desktop', route: 'search', exportFile: process.argv[2] ?? `${SYN}/casual-300.json` });
  const { page } = s;
  page.setDefaultTimeout(6000);
  await page.waitForTimeout(1200);
  await page.locator('.group-by').click();
  await page.waitForTimeout(300);

  const list = page.locator('#groupFields');
  const start = await list.boundingBox();
  const boxes = await list.locator('label').evaluateAll((labels) =>
    labels.map((label) => {
      const box = label.querySelector('input').getBoundingClientRect();
      return { says: label.textContent.trim(), x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }),
  );
  let furthest = 0;
  let missed = null;

  console.log(`The list opens ${Math.round(start.x)} px from the left and is ${Math.round(start.width)} px wide.`);
  await s.shot('looks-group-list-1-opened');

  for (const [i, field] of WANT.entries()) {
    const { x, y } = boxes.find((box) => box.says === field);
    await page.mouse.click(x, y);
    await page.waitForTimeout(400);

    const now = await list.boundingBox();
    const ticked = await list.locator('label', { hasText: new RegExp(`^${field}$`) }).locator('input').isChecked();

    if (now === null || !ticked) {
      missed = field;
      const heading = (await page.locator('.results h2').first().innerText()).replace(/\s+/g, ' ');
      const back = await page.locator('.results .back').first().isVisible().catch(() => false);
      console.log(`  ${field}: the press missed. The list ${now ? 'is open' : 'has shut'}, and the page reads "${heading}"${back ? ', a group nobody asked for' : ''}.`);
      await s.shot('looks-group-list-3-missed');
      break;
    }

    furthest = Math.max(furthest, Math.abs(now.x - start.x), Math.abs(now.y - start.y));
    console.log(`  ${field}: ticked. The list is now ${Math.round(now.x - start.x)} px across and ${Math.round(now.y - start.y)} px down from where it opened.`);
    if (i === 3) await s.shot('looks-group-list-2-slid');
  }

  console.log(`Furthest it moved while in use: ${Math.round(furthest)} px (want 0). Presses that missed: ${missed ?? 'none'} (want none).`);
  process.exitCode = furthest <= 4 && missed === null ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

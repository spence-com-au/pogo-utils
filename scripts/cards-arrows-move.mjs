// In a window as tall as a full-HD screen's, open a Pokémon's details and press the right arrow over and over without
// moving the mouse. The dialog is centred and as tall as its rows, so the arrow moves up and down as they come and go,
// and some presses land beside it and do nothing. Exits 1 while any press misses, 0 once none does, 2 if a step could
// not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({
    size: 'desktop',
    route: 'search',
    exportFile: `${SYN}/tags.json`,
    blockImages: true,
    context: { viewport: { width: 1920, height: 1000 } },
  });
  s.page.setDefaultTimeout(8000);
  await s.page.waitForSelector('ul.mons > li');
  await s.page.locator('ul.mons > li button').first().click();
  await s.page.waitForSelector('dialog.mon-detail[open]');
  await s.page.waitForTimeout(400);

  const look = () =>
    s.page.evaluate(() => {
      const arrow = document.querySelector('dialog.mon-detail[open] .next');
      const { left, top, width, height } = arrow.getBoundingClientRect();

      return { x: left + width / 2, y: top + height / 2, last: arrow.disabled, id: history.state?.mon };
    });

  let { x, y, id } = await look();
  const places = [y];
  let presses = 0;
  let missed = 0;

  for (; presses < 100; presses++) {
    await s.page.mouse.click(x, y);
    await s.page.waitForTimeout(25);

    const now = await look();

    if (now.last) {
      break;
    }

    if (now.id === id) {
      missed += 1;

      if (missed === 1) {
        // Where the pointer is, drawn for the screenshot alone.
        await s.page.evaluate(
          ([left, top]) => {
            const dot = document.createElement('div');

            dot.style.cssText = `position:fixed;left:${left - 7}px;top:${top - 7}px;width:14px;height:14px;border-radius:50%;background:#e0f;z-index:9`;
            dot.id = 'pointer';
            document.querySelector('dialog.mon-detail[open]').append(dot);
          },
          [x, y],
        );
        await s.shot('cards-arrows-move');
        await s.page.evaluate(() => document.querySelector('#pointer').remove());
      }

      // The reader moves the mouse to where the arrow has gone.
      ({ x, y } = now);
    }

    id = now.id;
    places.push(now.y);
  }

  console.log(`${presses} presses of the arrow, ${missed} of them missed it (want 0).`);
  console.log(`The arrow's middle was between ${Math.round(Math.min(...places))} and ${Math.round(Math.max(...places))}px down the window.`);
  process.exitCode = missed > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

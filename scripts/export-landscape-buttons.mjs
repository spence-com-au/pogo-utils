// On a phone held sideways, the 📱 panel hides its last row of buttons below its own edge, with room left under it.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  let hidden = 0;

  for (const viewport of [{ width: 844, height: 390 }, { width: 667, height: 375 }]) {
    s = await open({ size: 'landscape', route: 'search', blockImages: true, context: { viewport } });

    await s.openExport(`${SYN}/three.json`, { keepPanel: true });
    await s.page.waitForTimeout(400);

    const seen = await s.page.evaluate(() => {
      const panel = document.querySelector('.menu.phone .menu-panel');
      const box = panel.getBoundingClientRect();
      const buttons = [...panel.querySelectorAll('section[aria-labelledby="phone-yours"] button')].map((button) => {
        const { top, bottom } = button.getBoundingClientRect();

        return { name: button.innerText.trim(), top: Math.round(top), bottom: Math.round(bottom) };
      });

      return { edge: Math.round(box.bottom), window: innerHeight, buttons };
    });

    for (const { name, top, bottom } of seen.buttons) {
      const state = top >= seen.edge ? 'out of sight' : bottom > seen.edge ? 'cut off' : 'in sight';

      if (state !== 'in sight') {
        hidden += 1;
      }

      console.log(
        `${viewport.width}x${viewport.height}: "${name}" runs from ${top} to ${bottom} px. The panel ends at ${seen.edge}, the window at ${seen.window}: ${state}.`,
      );
    }

    if (viewport.width === 667) {
      console.log('Screenshot:', await s.shot('export-landscape-buttons'));
    }

    await s.close();
    s = undefined;
  }

  console.log('Wanted: both buttons in sight as the panel opens, since the window has room for them.');
  process.exitCode = hidden === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

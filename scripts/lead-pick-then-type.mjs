// The page says “Type a term or a Pokémon into the box and pick it from the list”. Two terms picked one after the
// other, as it says: is each a pill of its own? Exits 1 while the second runs on to the first, 0 once it does not, 2 if
// a step could not be done.
import { open } from '../harness/h.mjs';

const run = async (size) => {
  const s = await open({ size, route: 'search', blockImages: true });
  const { page } = s;
  page.setDefaultTimeout(8000);
  try {
    const press = (l) => (size === 'phone' ? l.tap() : l.click());
    const look = () => page.evaluate(() => ({
      pills: [...document.querySelectorAll('.pill')].map((p) => p.innerText.replace(/\s+/g, ' ').trim()),
      typed: document.activeElement?.value ?? '(not in the box)',
      list: [...document.querySelectorAll('[role=option]')].filter((o) => o.getClientRects().length).slice(0, 3).map((o) => o.innerText.replace(/\s+/g, ' ').trim().slice(0, 40)),
      note: [...document.querySelectorAll('.builder ~ *, .builder [role=status], .builder .error, .builder .note')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 2).map((t) => t.slice(0, 80)),
    }));
    await press(page.locator('.builder .add').first());
    await page.keyboard.type('shi', { delay: 40 });
    await page.waitForTimeout(300);
    const one = await look();
    await press(page.getByRole('option', { name: /^Shiny/ }).first());
    await page.waitForTimeout(400);
    const picked = await look();
    await s.shot(`lead-pick-then-type-${size}-picked`);
    await page.keyboard.type('leg', { delay: 40 });
    await page.waitForTimeout(400);
    const second = await look();
    await s.shot(`lead-pick-then-type-${size}`);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    const end = await look();
    console.log(size, '\n  typed shi  ', JSON.stringify(one), '\n  picked it  ', JSON.stringify(picked), '\n  typed leg  ', JSON.stringify(second), '\n  Enter      ', JSON.stringify(end), decodeURIComponent(page.url().split('?')[1] ?? ''));
    return second;
  } finally {
    await s.close();
  }
};
try {
  const all = await Promise.all([run('desktop'), run('phone')]);
  process.exitCode = all.some((x) => /shinyleg/i.test(x.typed)) ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
}

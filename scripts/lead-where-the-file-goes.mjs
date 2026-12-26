// The site asks for a list of every Pokémon you have. Does it say, before or after, that the file stays in this
// browser? Also watches what is sent while a made-up one is opened. Exits 1 while nothing says it, 0 once something
// does, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;
try {
  s = await open({ route: 'search', blockImages: true });
  const { page } = s;
  page.setDefaultTimeout(8000);
  const sent = [];
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(`${r.method()} ${new URL(r.url()).host}`); });
  const panel = async () => {
    const button = page.locator('.menu.phone .menu-toggle');
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
    await page.waitForTimeout(300);
    const text = await page.evaluate(() => document.querySelector('.menu.phone')?.innerText.replace(/\s+/g, ' ').trim());
    await page.keyboard.press('Escape');
    return text;
  };
  const said = [await page.evaluate(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ')), await panel()];
  await s.openExport(`${SYN}/casual-300.json`);
  await page.waitForTimeout(1500);
  said.push(await panel());
  for (const r of ['pokedex', 'integrations']) { await s.go(r); await page.waitForTimeout(700); said.push(await page.evaluate(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ').slice(0, 3000))); }
  console.log('Search:', said[0].slice(0, 330), '\nPanel before:', said[1], '\nPanel after:', said[2], '\nSent:', sent.length ? sent.join(', ') : 'nothing');
  process.exitCode = said.some((t) => /(stay|kept|keep|read)s? (only )?(in|on|by) (this|your) (browser|device|computer|phone)|never (leaves|sent)|not (sent|uploaded)/i.test(t ?? '')) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

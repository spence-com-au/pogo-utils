// With the demo phone on, Search and the Pokédex show its 12 made-up Pokémon in place of yours without saying so, and
// 📱 lists them under "Your Pokémon" without saying that yours are kept.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/typical-2000.json`, blockImages: true });

  const text = async () => (await s.page.locator('body').innerText()).replace(/\s+/g, ' ');
  const matching = async () => (await text()).match(/[\d,]+ of [\d,]+ match/)?.[0];

  await s.page.waitForTimeout(600);
  console.log('Before:', await matching());

  await s.page.locator('.menu.phone .menu-toggle').click();
  await s.page.getByRole('button', { name: 'Try the demo phone' }).click();
  await s.page.waitForFunction(() => /12 Pokémon/.test(document.querySelector('.menu.phone').innerText));

  const panel = (await s.page.locator('section[aria-labelledby="phone-yours"]').innerText()).replace(/\s+/g, ' ');

  console.log('Demo phone on. 📱 says:', panel);
  await s.page.locator('.menu.phone .menu-toggle').click();
  await s.page.waitForTimeout(400);

  const search = await text();

  console.log('Search says:', await matching(), '- the word "demo" is', /demo/i.test(search) ? 'there' : 'nowhere on the page');
  console.log('Screenshot:', await s.shot('export-demo-not-named'));

  await s.go('pokedex');
  await s.page.waitForTimeout(700);

  const dex = await text();

  console.log('The Pokédex says:', dex.match(/YOURS ?[\d,]*/i)?.[0], '- the word "demo" is', /demo/i.test(dex) ? 'there' : 'nowhere on the page');
  console.log('Wanted: both pages, or at least 📱, say these are the demo’s and that yours come back.');
  process.exitCode = /demo/i.test(search) || /demo|kept|come back/i.test(panel) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

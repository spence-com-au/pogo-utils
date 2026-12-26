// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
// The help window says that every term is in the list "with what it means". Looks up terms whose name alone does not say.
import { open, SYN } from '../harness/h.mjs';

const TERMS = [
  ['Weather Boosted', 'weather'],
  ['Exclusive Move', 'exclusive'],
  ['Adventure Effect', 'adventure'],
  ['Language Tag', 'language'],
  ['Photobomb', 'photo'],
  ['Can Fuse', 'can fuse'],
  ['Plus Move', 'plus move'],
  ['Max Spirit Level', 'max spirit'],
  ['Quantity', 'quant'],
  ['Age', 'age'],
  ['Attack IV Bars', 'attack iv'],
  ['Attack IV', 'attack iv'],
];
let s;

try {
  s = await open({ size: 'desktop', route: 'search', exportFile: `${SYN}/three.json`, blockImages: true });
  const { page } = s;

  await page.locator('.output button.guide').click();
  const lead = (await page.locator('dialog[open] .lead').innerText()).replace(/\s+/g, ' ').trim();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  console.log(`The help window: "${lead}"`);

  const bare = [];

  for (const [name, typed] of TERMS) {
    await page.locator('.output .meta button', { hasText: 'Clear' }).click();
    if (await page.locator('.builder .add').count()) await page.locator('.builder .add').click();
    await page.locator('#query').fill(typed);
    await page.waitForTimeout(250);
    const row = page.locator('#suggestions > li[role=option]').filter({ has: page.locator('.called', { hasText: new RegExp(`^${name}$`) }) }).first();
    const about = row.locator('.about');
    const says = (await about.count()) ? (await about.first().innerText()).trim() : '';
    if (says === '') bare.push(name);
    if (name === 'Weather Boosted') await s.shot('words-help-lead');
    console.log(`  ${name}: "${(await row.innerText()).replace(/\s+/g, ' ')}"`);
  }

  console.log(`${bare.length} of ${TERMS.length} say nothing but their name: ${bare.join(', ')} (want 0, or no such promise)`);
  process.exitCode = /what it means/.test(lead) && bare.length > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

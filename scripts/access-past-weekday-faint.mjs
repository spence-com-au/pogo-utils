// In the Calendar the weekday over a day gone by is drawn at about 2.3:1 in the light theme and 3.2:1 in the dark one,
// at 11px. Every word on the page is measured, so whatever else falls short is listed too.
// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
import { open } from '../harness/h.mjs';

/** Every text on the page whose contrast is under 4.5:1, or 3:1 where it is large, with each parent's opacity taken in. */
const faintWords = () => {
  const paper = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (colour) => {
    paper.clearRect(0, 0, 1, 1);
    paper.fillStyle = colour;
    paper.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = paper.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = ([r, g, b, a], back) => [r, g, b].map((v, i) => v * a + back[i] * (1 - a));
  const light = (colour) => {
    const [r, g, b] = colour.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const found = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const el = text.parentElement;
    const words = text.data.trim();
    const box = el.getBoundingClientRect();
    if (!words || !/[\p{L}\p{N}]/u.test(words) || !el.checkVisibility({ opacityProperty: true }) || box.width < 3 || el.closest('[aria-hidden=true], script, style, .sr')) continue;
    const chain = [];
    for (let at = el; at; at = at.parentElement) chain.unshift(at);
    const paint = (i, back) => {
      const style = getComputedStyle(chain[i]);
      const ground = over(rgba(style.backgroundColor), back);
      const inner = i === chain.length - 1 ? { ink: over(rgba(style.color), ground), ground } : paint(i + 1, ground);
      const faded = (colour) => over([...colour, +style.opacity], back);
      return { ink: faded(inner.ink), ground: faded(inner.ground) };
    };
    const { ink, ground } = paint(0, [255, 255, 255]);
    const [a, b] = [light(ink), light(ground)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    const style = getComputedStyle(el);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && +style.fontWeight >= 700);
    if (ratio < (large ? 3 : 4.5)) {
      const key = `${el.className || el.tagName.toLowerCase()} in .${el.parentElement.className.replace(/\s+/g, '.')} ${style.fontSize} ${ratio.toFixed(2)}:1`;
      found.set(key, [...(found.get(key) ?? []), words]);
    }
  }
  return [...found].map(([where, words]) => ({ where, words: [...new Set(words)].slice(0, 7), count: words.length }));
};

let s;
let short = 0;

try {
  for (const scheme of ['light', 'dark']) {
    s = await open({ size: 'desktop', route: 'events', scheme, offlineExternal: true });
    const { page } = s;
    page.setDefaultTimeout(6000);
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await page.getByRole('button', { name: /earlier day/ }).click();
    await page.locator('.agenda-day.past').first().waitFor();
    await page.mouse.move(2, 600);
    await page.waitForTimeout(500);
    const days = await page.locator('.agenda-day.past').count();
    const faint = await page.evaluate(faintWords);
    const over = await page.locator('.agenda-day.past .agenda-date').first().evaluate((date) => date.innerText.replace(/\s+/g, ' '));
    console.log(`${scheme}: ${days} days gone by, the first ${over}. Under 4.5:1 (3:1 where large):`);
    for (const { where, words, count } of faint) console.log(`  ${where}, ${count} times: ${words.join(', ')}`);
    if (faint.length === 0) console.log('  nothing');
    short += faint.filter(({ words }) => words.some((word) => /^(mon|tue|wed|thu|fri|sat|sun)/i.test(word))).length;
    if (scheme === 'light') await s.shot('access-past-weekday', { clip: { x: 100, y: 200, width: 700, height: 500 } });
    await s.close();
    s = undefined;
  }
  console.log(`Themes in which the weekday is too faint: ${short} of 2. Wanted: 0.`);
  process.exitCode = short === 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

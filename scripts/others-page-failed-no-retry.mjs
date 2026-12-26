// A page whose code could not be loaded says "Check your connection and try again." It has nothing to press, and stays
// when the connection is back. What works is a press of the page's own lit tab, which nothing says.
// Exits 1 while the message has no button and stays once online, 0 once either helps, 2 if a step fails.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'events', blockImages: true });
  const { page, context } = s;
  await page.locator('article.card').first().waitFor();

  await context.setOffline(true);
  await page.locator('nav a[href*="integrations"]').first().tap();
  const message = page.locator('.unloaded');
  await message.waitFor({ timeout: 15_000 });
  console.log(`Offline, the page says: "${(await message.innerText()).trim()}"`);
  const buttons = await page.locator('.unloaded button, .unloaded a, .unloaded ~ button').count();
  console.log(`Buttons in or under it: ${buttons}`);
  await s.shot('others-page-failed-no-retry');

  await context.setOffline(false);
  await page.waitForTimeout(6000);
  const stays = (await message.count()) > 0;
  console.log(`Six seconds after the connection is back, the message ${stays ? 'is still there' : 'is gone'}`);

  await page.locator('nav a[href*="integrations"]').first().tap();
  await page.waitForTimeout(1500);
  console.log(`After a press of the lit tab, the message ${(await message.count()) > 0 ? 'is still there' : 'is gone'}`);
  console.log('Wanted: a Try again button, as the Map and Search have, or a page that loads by itself once online.');
  process.exitCode = buttons === 0 && stays ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

// A newcomer on the Map reads "24 routes · 42 waypoints. Click a route or waypoint to zoom." and nothing on what a
// route or a waypoint is for: walking a route with, or teleporting to a place in, PGSharp. Exits 1 while no words in
// sight say so, 0 once some do, 2 if a step could not be done.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'map' });
  s.page.setDefaultTimeout(8000);
  await s.page.waitForTimeout(1500);

  const sidebar = s.page.locator('#sidebar');
  const arrival = (await sidebar.innerText()).replace(/\s+/g, ' ');

  await s.shot('journeys-map-what-for');
  await sidebar.getByText('Oceania').tap();
  await s.page.waitForTimeout(300);
  await sidebar.getByText('Australia', { exact: true }).first().tap();
  await s.page.waitForTimeout(300);

  const opened = (await sidebar.innerText()).replace(/\s+/g, ' ');

  await sidebar.locator('.name:visible').first().tap();
  await s.page.waitForTimeout(1500);

  const popup = (await s.page.locator('.leaflet-popup').allInnerTexts()).join(' ').replace(/\s+/g, ' ');

  await s.shot('journeys-map-what-for-selected');
  console.log(`On arrival: ${arrival.slice(0, 160)}`);
  console.log(`A selected entry's popup: ${popup || 'none'}`);
  console.log('Want: a line on what they are, such as "Walking routes and places to teleport to, for PGSharp."');
  process.exitCode = /walk|teleport|PGSharp|GPX/i.test(`${arrival} ${opened} ${popup}`) ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

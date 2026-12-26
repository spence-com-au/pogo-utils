// Exits 1 while the problem is there, 0 once it is gone, 2 if a step could not be done. Finishes within 60 s.
//
// Reloads the page while Send to phone is saving a filter. The demo phone is given another serial, and the parts that
// tap a real phone are stood in for, so that the page takes it for a real one. No phone is used. The same trick as the
// check in issue #2060, which asked for this question for battles.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'search', blockImages: true });

  const { page } = s;
  const asked = [];

  page.on('dialog', async (dialog) => {
    asked.push(dialog.type());
    await dialog.accept();
  });

  const stand = (glob, body) =>
    page.route(glob, (route) => route.fulfill({ contentType: 'text/javascript', body }));

  await page.route('**/demo-phone*.js', async (route) => {
    const response = await route.fetch();

    await route.fulfill({ response, body: (await response.text()).replace(/serial:\s*[\w$]+/, 'serial:"pixel"') });
  });
  await stand(
    '**/src/saved-*.js',
    `export const phoneFavourites = () => ({
      read: async () => [],
      save: () => new Promise((done) => setTimeout(done, 50000)),
      close: async () => {},
    });
    export const barOf = 0, fitName = (name) => name, panelOf = 0, pieces = 0, tilesIn = 0;`,
  );
  await stand(
    '**/src/ocr-*.js',
    `export const wasmEngine = () => ({ terminate() {} }), useEngine = () => {};
    export const centre = 0, findLine = 0, fold = 0, ocr = 0, ocrLine = 0;`,
  );
  await stand(
    '**/src/held-shell-*.js',
    `export const heldShell = async () => ({ open: () => true, shell: async () => '', close() {} });
    export const textOf = 0;`,
  );
  await stand('**/src/adb-*.js', 'export class Device {}');
  await stand('**/src/views-*.js', 'export const viewsOf = () => [], writeText = () => {};');

  const phone = page.locator('.menu.phone .menu-toggle');

  await phone.click();
  await page.getByRole('button', { name: 'Try the demo phone' }).click();
  await page.waitForTimeout(800);
  await phone.click();
  await page.locator('#filtersLabel button').click();
  await page.getByRole('button', { name: 'Send to phone' }).click();

  const dialog = page.locator('dialog.sending');

  await dialog.getByLabel('Nundo').check();
  await dialog.getByLabel('Tradeable').check();

  const before = (await dialog.innerText()).replace(/\s+/g, ' ').match(/Sends .*?done\./)?.[0];

  await dialog.getByRole('button', { name: /^Send/ }).click();
  await page.getByText('Sending 1 of 2').first().waitFor();
  await s.shot('filters-send-reload');
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);

  const left = await page.locator('main').innerText();

  console.log(`Before the send the dialog says "${before}"`);
  console.log(`Reloaded while "Sending 1 of 2": the browser asked ${asked.length} times (want 1)`);
  console.log(`After the reload the page says ${/Sending|Stopped|stopped/.test(left) ? 'something' : 'nothing'} about the send`);
  process.exitCode = asked.length > 0 ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}

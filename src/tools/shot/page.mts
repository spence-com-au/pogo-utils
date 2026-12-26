/**
 * How a script opens the site in a browser, and what it presses and types there as a reader would: the demo phone held,
 * a search typed, a panel opened. `pnpm shot` takes its screenshots with these, and the `qa-testing` skill's harness
 * tests the site with them.
 */

import type { BrowserContextOptions, Page } from 'playwright';

import { foldOf, LOCALE, SIZES, ZONE, type Size } from './plan.mts';

/** A browser set up as every shot is taken: a screen of `size`, in `LOCALE` and `ZONE`. */
export function contextOf(size: Size, dark: boolean): BrowserContextOptions {
  const { width, height, mobile } = SIZES[size];

  return {
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    locale: LOCALE,
    timezoneId: ZONE,
    colorScheme: dark ? 'dark' : 'light',
  };
}

/** How long a script waits for the server, a page or what it pressed there before it gives up. */
export const WAIT = 30_000;

/** Hold the demo phone through the phone button, and wait for its Pokémon to be read before closing the panel. */
export async function holdDemo(page: Page) {
  const toggle = page.locator('.menu.phone .menu-toggle');

  await toggle.click();
  await page.getByRole('button', { name: 'Try the demo phone' }).click();
  await page.getByRole('button', { name: 'Using the demo phone' }).waitFor({ timeout: WAIT });
  await page
    .locator('.menu.phone .menu-note')
    .filter({ hasText: /Pokémon, read/ })
    .waitFor({ timeout: WAIT });
  await toggle.click();
}

/** Type `text` into the Search box and leave it, which reads it into pills as a reader's leaving it does. */
export async function search(page: Page, text: string) {
  await page.locator('.builder .add').click();

  const box = page.locator('#query');

  await box.fill(text);
  await box.blur();
  await page.locator('#query').waitFor({ state: 'hidden', timeout: WAIT });
}

/** The panels the page draws a fold button for, by the name `--open` takes. */
const PANELS = `[...document.querySelectorAll('button.fold[aria-controls$="Body"]')]
  .map((fold) => fold.getAttribute('aria-controls').slice(0, -'Body'.length))`;

/**
 * Open `panel` by pressing its fold button, as a reader would, unless it is open already, when a press would fold it. A
 * page drawn without the panel is refused rather than shot folded.
 */
export async function open(page: Page, panel: string) {
  const fold = page.locator(foldOf(panel));

  if ((await fold.count()) === 0) {
    const panels = (await page.evaluate(PANELS)) as string[];

    throw new Error(
      `the page has no panel called ${JSON.stringify(panel)}` +
        (panels.length === 0 ? ', nor any other to open' : `, only ${panels.join(', ')}`),
    );
  }

  if ((await fold.getAttribute('aria-expanded')) === 'false') {
    await fold.click();
  }

  await page.locator(`${foldOf(panel)}[aria-expanded="true"]`).waitFor({ timeout: WAIT });
}

/**
 * The site in a real browser, driven as a reader drives it. Import it by its absolute path from a script anywhere:
 *
 *   import { launch, openExport, results, search } from 'CHECKOUT/.claude/skills/qa-testing/scripts/harness.mts';
 *
 *   const session = await launch({ route: 'search', size: 'phone' });
 *
 *   try {
 *     await openExport(session.page, file);
 *     await search(session.page, 'shiny & !shadow');
 *     console.log(await results(session.page), session.log);
 *   } finally {
 *     await session.close();
 *   }
 *
 * It opens the build under test, at the address `prepare.mts` was given. `SITE` in the environment names another, such
 * as a changed copy of the build. `CHROMIUM` names a browser to run in place of the Chromium Playwright downloads, as
 * it does for `pnpm shot`, though a cloud session's own is found without it.
 */

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit, type BrowserContextOptions, type Page } from 'playwright';

import { WAIT } from '../../../../src/tools/shot/page.mts';
import { LOCALE, SIZES, urlOf, ZONE, type Size } from '../../../../src/tools/shot/plan.mts';

export { holdDemo, open, search } from '../../../../src/tools/shot/page.mts';

/** The work folder of a round of testing, in the checkout and never committed. */
export const WORK = fileURLToPath(new URL('../../../../.cache/qa/', import.meta.url));

/** Where `prepare.mts` notes the address of the build under test, so that no script opens another build by chance. */
export const SERVED = `${WORK}site`;

const ENGINES = { chromium, firefox, webkit };

export type Engine = keyof typeof ENGINES;

/** Where a Claude Code cloud session keeps its Chromium, which is not the build Playwright looks for. */
const CLOUD_CHROMIUM = '/opt/pw-browsers/chromium';

/** The Chromium to run in place of Playwright's own, where there is one. */
const CHROMIUM = process.env.CHROMIUM || (existsSync(CLOUD_CHROMIUM) ? CLOUD_CHROMIUM : undefined);

/** What a sprite, a map tile or a background answers while the network is stubbed: one opaque green pixel. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** What a page said and asked for while it was open. Empty `errors` and `console` are part of every pass. */
export interface Log {
  /** Uncaught errors and unhandled rejections, a crash included. */
  errors: string[];

  /** Warnings and errors on the console. */
  console: string[];

  /** Every request that left the site, stubbed or not. */
  external: string[];

  /** Every request that failed, and why. */
  failed: string[];
}

export interface Launch {
  engine?: Engine;

  /** The fragment route to open, `pokedex?q=pika`. The page is left blank where it is null. */
  route?: string | null;

  size?: Size;
  dark?: boolean;
  zone?: string;

  /** The address to open in place of the build under test's. */
  site?: string;

  /** What a request to another host gets: one green pixel, so a run is quick and hermetic, the host, or a failure. */
  others?: 'stub' | 'real' | 'fail';

  /** Script the page runs before any of its own, for a stub such as `navigator.usb`. */
  before?: string;

  args?: string[];
  context?: BrowserContextOptions;
}

/** Opens a browser on one page of the site. Close it in a `finally`, or a failed script leaves it running. */
export async function launch({
  engine = 'chromium',
  route = '',
  size = 'desktop',
  dark = false,
  zone = ZONE,
  site = process.env.SITE ?? readFileSync(SERVED, 'utf8'),
  others = 'stub',
  before,
  args = [],
  context: options = {},
}: Launch = {}) {
  const browser = await ENGINES[engine].launch({ args, executablePath: engine === 'chromium' ? CHROMIUM : undefined });
  const { width, height, mobile } = SIZES[size];
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: mobile,
    locale: LOCALE,
    timezoneId: zone,
    colorScheme: dark ? 'dark' : 'light',

    // Firefox emulates no phone, and only Chromium grants the clipboard.
    ...(engine === 'firefox' ? {} : { isMobile: mobile }),
    ...(engine === 'chromium' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}),
    ...options,
  });

  // Short, so a selector that has gone stale fails while the script's own time limit still has room to say so.
  context.setDefaultTimeout(8_000);

  const log: Log = { errors: [], console: [], external: [], failed: [] };

  await context.route(
    (url) => url.origin !== new URL(site).origin && /^https?:$/.test(url.protocol),
    async (request) => {
      log.external.push(request.request().url());

      if (others === 'real') {
        await request.continue();
      } else if (others === 'fail') {
        await request.abort();
      } else {
        await request.fulfill({ contentType: 'image/png', body: PIXEL });
      }
    },
  );

  context.on('page', (opened) => {
    opened.on('pageerror', (error) => log.errors.push(error.stack ?? String(error)));
    opened.on('crash', () => log.errors.push('the page crashed'));
    opened.on('requestfailed', (request) => log.failed.push(`${request.url()} ${request.failure()?.errorText}`));
    opened.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) {
        log.console.push(`${message.type()}: ${message.text()}`);
      }
    });
  });

  if (before !== undefined) {
    await context.addInitScript(before);
  }

  /** Another tab of the same browser, for two of them sharing what the site keeps. */
  const tab = async (to: string | null) => {
    const page = await context.newPage();

    if (to !== null) {
      await page.goto(urlOf(site, to));
      await page.locator('.menu.phone').waitFor({ timeout: WAIT });
    }

    return page;
  };

  return { browser, context, page: await tab(route), tab, log, close: () => browser.close() };
}

/**
 * Waits for two frames to be drawn, which is as long as a press takes to reach the screen. For anything slower, wait on
 * what it brings about rather than for a length of time, which is wrong on a busy machine and slow on an idle one.
 */
export async function drawn(page: Page) {
  await page.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
}

const KEPT = `(async () => {
  const answer = (request) =>
    new Promise((done, fail) => {
      request.onsuccess = () => done(request.result);
      request.onerror = () => fail(request.error);
    });
  const databases = {};

  for (const { name } of await indexedDB.databases()) {
    const database = await answer(indexedDB.open(name));

    for (const store of database.objectStoreNames) {
      const kept = database.transaction(store).objectStore(store);
      const [keys, values] = await Promise.all([answer(kept.getAllKeys()), answer(kept.getAll())]);

      databases[name + ' ' + store] = Object.fromEntries(keys.map((key, at) => [key, values[at]]));
    }

    database.close();
  }

  return { localStorage: { ...localStorage }, indexedDB: databases };
})()`;

/**
 * Everything the site keeps in this browser, by `localStorage` key and by IndexedDB database and store. The whole text
 * of the export is in it, so print a length or a count out of it.
 */
export async function kept(page: Page) {
  return (await page.evaluate(KEPT)) as {
    localStorage: Record<string, string>;
    indexedDB: Record<string, Record<string, unknown>>;
  };
}

/** Opens the 📱 panel, or shuts it, unless it already is. */
export async function panel(page: Page, shown = true) {
  const toggle = page.locator('.menu.phone .menu-toggle');

  if ((await toggle.getAttribute('aria-expanded')) !== String(shown)) {
    await toggle.click();
  }
}

/**
 * Opens an export through the 📱 panel's own file input and waits for the site to have read it. Answers what the panel
 * then says of it, which for a real export holds the trainer's name, so keep that out of anything published.
 *
 * The export of a different trainer brings up a prompt before it replaces the one read before, and the panel goes on
 * saying it is reading until that is answered. So the wait ends on the prompt too: press `.replace-accept` or
 * `.replace-cancel` in `dialog.replace[open]` to go on.
 *
 * `file` is best a path, as Playwright refuses a buffer of more than 50 MB.
 */
export async function openExport(page: Page, file: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0]) {
  await panel(page);
  await page.locator('.menu.phone input[type=file]').setInputFiles(file);
  await drawn(page);

  const note = page.locator('.menu.phone .menu-section').last().locator('.menu-note').first();
  const prompt = page.locator('dialog.replace[open]');

  await note
    .filter({ hasNotText: 'Reading your Pokémon' })
    .or(prompt)
    .first()
    .waitFor({ timeout: 2 * WAIT });

  const said = await note.textContent();

  if ((await prompt.count()) === 0) {
    await panel(page, false);
  }

  return said;
}

/** Presses the filter called `name` in the Search page's Filters panel, opening the panel first. */
export async function pressFilter(page: Page, name: string) {
  const body = page.locator('#filtersBody');

  if (!(await body.isVisible())) {
    await page.locator('button.fold[aria-controls="filtersBody"]').click();
  }

  await body
    .locator('.saved')
    .filter({ has: page.getByText(name, { exact: true }) })
    .locator('button:not(.grip):not(.drop)')
    .first()
    .click();
}

/** What the Search page answers: the pills it read the search as, how many match, its notes and its first cards. */
export async function results(page: Page, cards = 5) {
  await drawn(page);

  const heading = await page
    .locator('#resultsLabel')
    .textContent({ timeout: 1_000 })
    .catch(() => null);
  const [, matches] = /^([\d,]+) of [\d,]+ match/.exec(heading ?? '') ?? [];
  const buttons = await page.locator('.results ul.mons:not([hidden]) > li button').all();

  return {
    pills: (await page.locator('.builder .pills').innerText()).replace(/\s+/g, ' ').trim(),
    matches: matches === undefined ? null : Number(matches.replaceAll(',', '')),
    heading,
    notes: await page.locator('.results p.empty').allTextContents(),
    cards: await Promise.all(buttons.slice(0, cards).map((card) => card.getAttribute('aria-label'))),
  };
}

const WATCH = `
  globalThis.qa ??= {};
  qa.blocks = [];
  qa.watch?.disconnect();
  qa.watch = new PerformanceObserver((list) => {
    qa.blocks.push(...list.getEntries().map(({ duration }) => Math.round(duration)));
  });
  qa.watch.observe({ type: 'longtask' });
  qa.start = performance.now();
`;

/**
 * How long `act` took to reach the screen, and each block of the main thread over 50 ms meanwhile. Chromium alone
 * reports the blocks. Timings mean something only with nothing else running on the machine.
 */
export async function timed(page: Page, act: () => Promise<unknown>) {
  await page.evaluate(WATCH);
  await act();
  await drawn(page);

  return (await page.evaluate('({ ms: Math.round(performance.now() - qa.start), blocks: qa.blocks })')) as {
    ms: number;
    blocks: number[];
  };
}

/** Slows the page's CPU by `rate`, as Chromium's DevTools do: 4 is a mid-range phone, 6 a slow one. */
export async function throttle(page: Page, rate: number) {
  const cdp = await page.context().newCDPSession(page);

  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
}

/** The page's JavaScript heap in MB, with everything nothing holds collected first. Chromium alone. */
export async function heap(page: Page) {
  const cdp = await page.context().newCDPSession(page);

  await cdp.send('HeapProfiler.collectGarbage');

  const { usedSize } = await cdp.send('Runtime.getHeapUsage');

  await cdp.detach();

  return Math.round(usedSize / 2 ** 20);
}

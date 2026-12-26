/**
 * The site in a real browser, driven as a reader drives it. Import it by its absolute path from a script anywhere:
 *
 * ```js
 * import { launch, openExport, results, search } from 'CHECKOUT/.claude/skills/qa-testing/scripts/harness.mts';
 *
 * const session = await launch({ route: 'search', size: 'phone' });
 *
 * try {
 *   await openExport(session.page, file);
 *   await search(session.page, 'shiny & !shadow');
 *   console.log(await results(session.page), session.log);
 * } finally {
 *   await session.close();
 * }
 * ```
 *
 * It opens the build under test, at the address `prepare.mts` was given. `SITE` in the environment names another, such
 * as a changed copy of the build.
 */

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit, type BrowserContextOptions, type Locator, type Page } from 'playwright';

import { contextOf, open, WAIT } from '../../../../src/tools/shot/page.mts';
import { urlOf, ZONE, type Size } from '../../../../src/tools/shot/plan.mts';

export { holdDemo, open, search } from '../../../../src/tools/shot/page.mts';

/** The work folder of a round of testing, in the checkout and never committed. */
export const WORK = fileURLToPath(new URL('../../../../.cache/qa/', import.meta.url));

/** Where `prepare.mts` notes the address of the build under test, so that no script opens another build by chance. */
export const SERVED = `${WORK}site`;

const ENGINES = { chromium, firefox, webkit };

export type Engine = keyof typeof ENGINES;

/** What each engine is opened with that the others are not. */
const OWN: Record<Engine, BrowserContextOptions> = {
  chromium: { permissions: ['clipboard-read', 'clipboard-write'] },

  // As a phone it puts a warning of Playwright's own on the console. The clipboard needs no permission here.
  firefox: { isMobile: false },

  // Playwright knows no permission to write to the clipboard here, and a press needs none.
  webkit: { permissions: ['clipboard-read'] },
};

/**
 * Where a Claude Code cloud session keeps its Chromium, which is not the build Playwright looks for. `pnpm shot` is
 * told of it through `CHROMIUM`. A round of testing runs hundreds of scripts, so here it is found without being named.
 */
const CLOUD_CHROMIUM = '/opt/pw-browsers/chromium';

/** What a sprite, a map tile or a background answers while the network is stubbed: one opaque green pixel. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mNg+M8AAAICAQBF9FLUAAAAAElFTkSuQmCC',
  'base64',
);

/**
 * Script for `before` that has WebKit's Linux build give out the focus as Safari does. There a button, a link or a tick
 * box takes none when it is pressed, by mouse or through its label. The focus goes to what is around it, or to nothing.
 * The builds part in WebKit's `HTMLFormControlElement::isMouseFocusable` and `HTMLAnchorElement::isMouseFocusable`.
 */
export const SAFARI_FOCUS = `{
  const takesNone = 'button, a[href], input:is([type=checkbox], [type=radio], [type=file])';
  const takes = '[tabindex], [contenteditable], dialog[open], summary';

  addEventListener('mousedown', (event) => {
    const pressed = event.target.closest(takesNone + ', ' + takes + ', input, select, textarea');

    if (event.defaultPrevented || !pressed?.matches(takesNone) || pressed.matches(takes)) return;

    event.preventDefault();

    const around = pressed.closest(takes);

    if (around) around.focus({ preventScroll: true });
    else document.activeElement?.blur();
  });

  addEventListener('click', (event) => {
    const control = event.target.closest('label')?.control;

    if (event.defaultPrevented || !control?.matches(takesNone) || control.contains(event.target)) return;

    event.preventDefault();
    control.click();
  });
}`;

/** What a page said and asked for while it was open. Empty `errors` and `console` are part of every pass. */
export interface Log {
  /** Uncaught errors and unhandled rejections, a crash included. */
  errors: string[];

  /** Warnings and errors on the console. */
  console: string[];

  /** Every request for another host, whatever answered it. */
  external: string[];

  /** Every request that failed, and why. */
  failed: string[];
}

export interface Launch {
  engine?: Engine;
  size?: Size;
  dark?: boolean;
  zone?: string;
  args?: string[];
  context?: BrowserContextOptions;

  /** The fragment route to open, `pokedex?q=pika`. The page is left blank where it is null. */
  route?: string | null;

  /** The address to open in place of the build under test's. */
  site?: string;

  /**
   * What a request to another host gets: the real thing, a failure or one green pixel, which is quick and hermetic. The
   * browser has its cache with the real thing alone, as Playwright turns it off wherever it answers a request itself.
   */
  others?: 'stub' | 'real' | 'fail';

  /** Script the page runs before any of its own, for a stub such as `navigator.usb`. */
  before?: string;
}

/** Opens a browser on one page of the site. Close it in a `finally`, as a script never ends while it has one open. */
export async function launch({
  engine = 'chromium',
  size = 'desktop',
  dark = false,
  zone = ZONE,
  args = [],
  context: options = {},
  route = '',
  site = process.env.SITE ?? readFileSync(SERVED, 'utf8'),
  others = 'stub',
  before,
}: Launch = {}) {
  const found = process.env.CHROMIUM || (existsSync(CLOUD_CHROMIUM) ? CLOUD_CHROMIUM : undefined);
  const browser = await ENGINES[engine].launch({ args, executablePath: engine === 'chromium' ? found : undefined });
  const context = await browser.newContext({
    ...contextOf(size, dark),
    timezoneId: zone,
    ...OWN[engine],
    ...options,
  });

  // Short, so a selector that has gone stale fails while the script's own time limit still has room to say so.
  context.setDefaultTimeout(8_000);

  const log: Log = { errors: [], console: [], external: [], failed: [] };

  const leaves = (url: URL) => url.origin !== new URL(site).origin && /^https?:$/.test(url.protocol);

  if (others !== 'real') {
    await context.route(leaves, (request) =>
      others === 'fail' ? request.abort() : request.fulfill({ contentType: 'image/png', body: PIXEL }),
    );
  }

  context.on('request', (request) => {
    if (leaves(new URL(request.url()))) {
      log.external.push(request.url());
    }
  });

  context.on('page', (opened) => {
    opened.on('crash', () => log.errors.push('the page crashed'));
    opened.on('requestfailed', (request) => log.failed.push(`${request.url()} ${request.failure()?.errorText}`));
    opened.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) {
        log.console.push(`${message.type()}: ${message.text()}`);
      }
    });

    // The stack is empty, not missing, for a promise rejected with text and in WebKit for a `fetch` that failed.
    opened.on('pageerror', (error) => log.errors.push(error.stack || String(error)));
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

  try {
    return { browser, context, page: await tab(route), tab, log, close: () => browser.close() };
  } catch (error) {
    // The caller has nothing to close yet.
    await browser.close();

    throw error;
  }
}

/**
 * Waits for two frames to be drawn, which is as long as a press takes to reach the screen. For anything slower, wait on
 * what it brings about rather than for a length of time, which is wrong on a busy machine and slow on an idle one.
 */
export async function drawn(page: Page) {
  await page.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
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
export async function openExport(page: Page, file: Parameters<Locator['setInputFiles']>[0]) {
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
  await open(page, 'filters');
  await page
    .locator('#filtersBody')
    .locator('.saved')
    .filter({ has: page.getByText(name, { exact: true }) })
    .locator('button:not(.grip):not(.drop)')
    .first()
    .click();
}

/**
 * What the Search page answers: the pills it read the search as, how many match, its first cards and its `notes`, which
 * are why a search was refused or cannot be copied as well as what it says in place of cards.
 */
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
    notes: await page.locator('.builder .output > p:not([hidden]), .results p.empty').allTextContents(),
    cards: await Promise.all(buttons.slice(0, cards).map((card) => card.getAttribute('aria-label'))),
  };
}

const WATCH = `
  globalThis.qa ??= {};
  qa.blocks = [];
  qa.presses = [];
  qa.watch?.disconnect();
  qa.watch = new PerformanceObserver((list) => {
    for (const { entryType, duration } of list.getEntries()) {
      (entryType === 'event' ? qa.presses : qa.blocks).push(Math.round(duration));
    }
  });

  // Firefox logs a warning when asked to watch for a type it does not know.
  for (const type of ['longtask', 'event'].filter((one) => PerformanceObserver.supportedEntryTypes.includes(one))) {
    qa.watch.observe({ type, durationThreshold: 16 });
  }

  qa.start = performance.now();
`;

/**
 * How long `act` took to reach the screen, and each block of the main thread over 50 ms meanwhile, which Chromium alone
 * reports. `press` is what a reader waits for: the longest the browser took from a press or a key to its next frame, 0
 * for one under 16 ms. `ms` is the whole of `act` with Playwright's own checks before each press, which come to 50 ms
 * or more. It is for a press within a page, since a page that loads anew takes the watch with it. Timings mean
 * something only with nothing else running on the machine.
 */
export async function timed(page: Page, act: () => Promise<unknown>) {
  await page.evaluate(WATCH);
  await act();
  await drawn(page);

  return (await page.evaluate(
    '({ ms: Math.round(performance.now() - qa.start), press: Math.max(0, ...qa.presses), blocks: qa.blocks })',
  )) as { ms: number; press: number; blocks: number[] };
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

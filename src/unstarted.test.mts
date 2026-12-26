/**
 * What `index.html` does where the site's scripts did not load, run out of the markup itself against a stand-in for the
 * page. It has to work with none of the site's code, so there is no module to import it from.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

import { expect, test, vi } from 'vitest';

const HTML = readFileSync(join(import.meta.dirname, '..', 'index.html'), 'utf8');
const PAGE = 'https://spence.com.au/pogo-utils/#/map';
const FILES = ['src/main.css', 'src/main.js', 'src/chunk-A.js'].map(
  (path) => `https://spence.com.au/pogo-utils/${path}`,
);

/**
 * A page whose root holds `drawn` as its window loads, and whose files answer, those in `broken` with an error, unless
 * `gone` has them.
 */
function loaded({
  drawn = [],
  gone = [],
  broken = [],
}: { drawn?: unknown[]; gone?: string[]; broken?: string[] } = {}) {
  const root = [...drawn];
  const button = Object.assign(new EventTarget(), { ariaDisabled: null as string | null });
  const message = { querySelector: () => button };
  const window = new EventTarget();
  const calls: string[] = [];

  runInNewContext(/<script>([\s\S]*?)<\/script>/.exec(HTML)?.[1] ?? '', {
    AbortSignal,
    addEventListener: window.addEventListener.bind(window),
    document: {
      getElementById: () => ({ hasChildNodes: () => root.length > 0, append: (node: unknown) => root.push(node) }),
      querySelector: () => ({ content: message }),
    },
    fetch: async (url: string, { cache }: RequestInit) => {
      calls.push(`${cache} ${url}`);

      if (gone.includes(url)) {
        throw new TypeError('Failed to fetch');
      }

      return new Response('', { status: broken.includes(url) ? 503 : 200 });
    },
    location: { href: PAGE, reload: () => calls.push('reload') },
    performance: { getEntriesByType: () => FILES.map((name) => ({ name })) },
  });
  window.dispatchEvent(new Event('load'));

  return { root, message, button, calls };
}

test('a page that is still empty once its scripts have run or failed says so', () => {
  const { root, message } = loaded();

  expect(root).toEqual([message]);
});

test('a page that has started says nothing', () => {
  expect(loaded({ drawn: ['the shell'] }).root).toEqual(['the shell']);
});

test('Try again fetches every file past the cache and then reloads, whichever of them is still missing', async () => {
  const { button, calls } = loaded({ gone: FILES.slice(2) });

  button.dispatchEvent(new Event('click'));
  button.dispatchEvent(new Event('click'));

  await vi.waitFor(() => expect(calls).toContain('reload'));
  expect(calls).toEqual([...[PAGE, ...FILES].map((url) => `reload ${url}`), 'reload']);
});

test.each([
  ['does not answer', { gone: [PAGE, ...FILES] }],
  ['answers with an error', { broken: [PAGE] }],
])('Try again keeps the message where the page itself %s', async (_, files) => {
  const { button, calls } = loaded(files);

  button.dispatchEvent(new Event('click'));
  expect(button.ariaDisabled).toBe('true');

  await vi.waitFor(() => expect(button.ariaDisabled).toBe('false'));
  expect(calls).not.toContain('reload');
});

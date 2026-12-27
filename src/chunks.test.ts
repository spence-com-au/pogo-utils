/**
 * `loadChunk` reloads a tab whose build a deploy has taken away, which matters only if it reloads exactly once a
 * deploy: never would leave the reader the raw "Failed to fetch dynamically imported module", and every time would
 * reload the page under them on each try at a chunk the new build cannot load either.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { FakeStorage } from './testing/storage.js';

const gone = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));

/** The tab's session storage, which outlives a reload as the module instance does not. */
let stored: Map<string, string>;
let reload: ReturnType<typeof vi.fn>;

/** The page as its tab is reloaded or closed. */
let page: EventTarget;

/** What was fetched, and how, in the order `reload` and `fetch` were called. */
let calls: string[];

/** What Pages answers a fetch with, for the build it serves: that build's `ETag`. */
let served: () => Response;

/** Puts another build in place of the one served, as a deploy does. */
const deploy = (etag: string) => {
  served = () => new Response('', { headers: { ETag: etag } });
};

beforeEach(() => {
  stored = new Map();
  calls = [];
  deploy('"1"');
  reload = vi.fn(() => calls.push('reload'));
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push(`${init.cache} ${url}`);

    return served();
  });
  vi.stubGlobal('document', {
    querySelectorAll: (selector: string) =>
      selector === 'script[src]'
        ? [{ src: 'https://spence.com.au/pogo-utils/src/main.js' }]
        : [{ href: 'https://spence.com.au/pogo-utils/src/main.css' }],
  });
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  vi.stubGlobal('location', { reload });
  vi.stubGlobal('navigator', { onLine: true });
  page = new EventTarget();
  vi.stubGlobal('dispatchEvent', page.dispatchEvent.bind(page));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A fresh document's copy of the module, which reads the tab's storage as it starts. */
async function fresh() {
  vi.resetModules();

  return import('./chunks.js');
}

const load = async () => (await fresh()).loadChunk;

/** Whether `promise` has settled once everything already queued has run, which a never-settled one has not. */
async function settled(promise: Promise<unknown>) {
  let done = false;

  promise.then(
    () => (done = true),
    () => (done = true),
  );
  await new Promise((resolve) => setTimeout(resolve));

  return done;
}

test('a chunk that arrives is handed over untouched', async () => {
  const loadChunk = await load();

  await expect(loadChunk(async () => ({ default: 'page' }))).resolves.toEqual({ default: 'page' });
  expect(reload).not.toHaveBeenCalled();
});

test('a chunk lost on the way is asked for again once the site has answered, and nothing is reloaded', async () => {
  const loadChunk = await load();
  const lostOnce = vi.fn(async () => 'page').mockImplementationOnce(gone);

  await expect(
    loadChunk(() => {
      calls.push('import');

      return lostOnce();
    }),
  ).resolves.toBe('page');
  expect(calls).toEqual([
    'import',
    'reload https://spence.com.au/pogo-utils/src/main.js',
    'reload https://spence.com.au/pogo-utils/src/main.css',
    'import',
  ]);
});

test('a chunk a deploy took away reloads the page, and the reloaded page reports it failing again', async () => {
  // The first failure reloads, and is never reported: the page is going.
  expect(await settled((await load())(gone))).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);

  // The reloaded page fetching its own page chunk is no reason to forget it is the reload. The bug this pins: clearing
  // the mark on any chunk that arrives let every later click reload the page again rather than say why it did nothing.
  const reloaded = await load();

  await reloaded(async () => 'page');
  await expect(reloaded(gone)).rejects.toThrow('Failed to fetch dynamically imported module');
  await expect(reloaded(gone)).rejects.toThrow();
  expect(reload).toHaveBeenCalledTimes(1);
});

test('a reloaded page reloads again for a chunk that a later deploy took away', async () => {
  await settled((await load())(gone));

  for (const [index, etag] of ['"2"', '"3"'].entries()) {
    const reloaded = await load();

    await reloaded(async () => 'page');
    deploy(etag);
    expect(await settled(reloaded(gone))).toBe(false);
    expect(reload).toHaveBeenCalledTimes(index + 2);
  }

  // The newest build cannot load it either.
  await expect((await load())(gone)).rejects.toThrow('Failed to fetch dynamically imported module');
  expect(reload).toHaveBeenCalledTimes(3);
});

test('a reloaded page that cannot tell which build is served reports the failure', async () => {
  await settled((await load())(gone));

  const reloaded = await load();

  // A connection lost, a server failing with an `ETag` of its own, and one that sends none, as `pnpm serve` does.
  for (const answer of [
    () => Promise.reject(new TypeError('Failed to fetch')),
    () => Promise.resolve(new Response('', { status: 503, headers: { ETag: '"error"' } })),
    () => Promise.resolve(new Response('')),
  ]) {
    vi.stubGlobal('fetch', answer);
    await expect(reloaded(gone)).rejects.toThrow('Failed to fetch dynamically imported module');
  }

  expect(reload).toHaveBeenCalledTimes(1);
});

test('the entries the document names are fetched past the cache before the reload, which would otherwise reuse them', async () => {
  // Pages serves the unhashed `main.js` and `main.css` with `max-age=600`, and Chrome's reload revalidates only the
  // document: without these, a deploy within ten minutes of the tab's load reloads into the same missing chunk.
  await settled((await load())(gone));

  expect(calls).toEqual([
    'reload https://spence.com.au/pogo-utils/src/main.js',
    'reload https://spence.com.au/pogo-utils/src/main.css',
    'reload',
  ]);
});

test.each([
  ['cannot be reached', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['answers with an error', async () => new Response('', { status: 503, headers: { ETag: '"error"' } })],
  [
    'never answers',
    (_url: string, { signal }: RequestInit) =>
      new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason))),
  ],
])('where the site %s, the failure is reported rather than reloaded for', async (_what, answer) => {
  // The browser still says that it is online, and the reload would leave its own error, or the server's, for the site.
  const timeout = AbortSignal.timeout.bind(AbortSignal);

  // A second passes as a millisecond.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => timeout(ms / 1000));
  vi.stubGlobal('fetch', answer);

  await expect((await load())(gone)).rejects.toThrow('Failed to fetch dynamically imported module');
  expect(reload).not.toHaveBeenCalled();
});

test('a server that sends no `ETag`, as `pnpm serve` sends none, is reloaded from once', async () => {
  served = () => new Response('');

  expect(await settled((await load())(gone))).toBe(false);
  await expect((await load())(gone)).rejects.toThrow('Failed to fetch dynamically imported module');
  expect(reload).toHaveBeenCalledTimes(1);
});

test('a document after the reloaded one may reload for the next deploy', async () => {
  await settled((await load())(gone));
  await load();
  await settled((await load())(gone));

  expect(reload).toHaveBeenCalledTimes(2);
});

test('a chunk a deploy took away while the document would ask before it goes is reported, and reloaded for once it would not', async () => {
  // As a battle on a phone has it ask. Reloading would end the battle, or leave the page loading for the rest of it
  // where the reader told the browser to stay.
  const ask = (event: Event) => event.preventDefault();
  const { loadChunk, ReloadHeldOff } = await fresh();

  page.addEventListener('beforeunload', ask);
  await expect(loadChunk(gone)).rejects.toThrow(ReloadHeldOff);
  expect(reload).not.toHaveBeenCalled();

  page.removeEventListener('beforeunload', ask);
  expect(await settled(loadChunk(gone))).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
});

test('what the reader gave the page is kept before a reload, or nothing is reloaded', async () => {
  const loadChunk = await load();

  await expect(loadChunk(gone, async () => false)).rejects.toThrow('Failed to fetch dynamically imported module');
  expect(reload).not.toHaveBeenCalled();

  expect(await settled(loadChunk(gone, async () => calls.push('kept') > 0))).toBe(false);
  expect(calls.slice(-2)).toEqual(['kept', 'reload']);
});

test('nothing is kept for the next document where the page is not to be reloaded', async () => {
  const carry = vi.fn(async () => true);

  vi.stubGlobal('navigator', { onLine: false });

  await expect((await load())(gone, carry)).rejects.toThrow('Failed to fetch dynamically imported module');
  expect(carry).not.toHaveBeenCalled();
});

test('offline, the failure is reported rather than reloaded for', async () => {
  vi.stubGlobal('navigator', { onLine: false });

  await expect((await load())(gone)).rejects.toThrow();
  expect(reload).not.toHaveBeenCalled();
});

test('with storage blocked, the failure is reported rather than risk reloading on every try', async () => {
  vi.stubGlobal('sessionStorage', {
    getItem: () => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    },
    setItem: () => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    },
  });

  await expect((await load())(gone)).rejects.toThrow();
  expect(reload).not.toHaveBeenCalled();
});

test('with storage that reads but refuses writes, the failure is reported rather than reload with no mark to stop it', async () => {
  // The case the probe at load cannot catch: the read answers, so this document is not taken for a reload, and only the
  // write that marks the reload fails. Reloading anyway would never find the mark, and so reload on every try.
  const storage = new FakeStorage();

  storage.refusesWrites = true;
  vi.stubGlobal('sessionStorage', storage);

  await expect((await load())(gone)).rejects.toThrow('Failed to fetch dynamically imported module');
  expect(reload).not.toHaveBeenCalled();
});

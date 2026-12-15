import { afterEach, expect, test, vi } from 'vitest';

import { fetchOk, httpStatus, redirectOf } from './fetch-ok.mts';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a response that is ok is answered as it came', async () => {
  const response = Response.json([]);

  vi.stubGlobal('fetch', async () => response);
  await expect(fetchOk('data/gpx-paths.json')).resolves.toBe(response);
});

/** The options go through to `fetch` as given, which is how the feeds ask for the browser's cache. */
test('what the caller asks of the request reaches it', async () => {
  const fetch = vi.fn(async () => Response.json([]));

  vi.stubGlobal('fetch', fetch);
  await fetchOk('data/events-feed.json', { cache: 'default' });
  expect(fetch).toHaveBeenCalledWith('data/events-feed.json', { cache: 'default' });
});

/** HTTP/1.1 says why as well as what, and the reason reads better than the number alone. */
test('a status the server refused on names itself', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 503, statusText: 'Service Unavailable' }));
  await expect(fetchOk('data/gpx-paths.json')).rejects.toThrow(/^503 Service Unavailable$/);
});

/**
 * HTTP/2 has no reason phrase, which is how GitHub Pages answers a browser — so this is the 404 a reader actually sees,
 * and a trailing space would put a gap before the full stop of the map's banner.
 */
test('a status without a reason phrase is the bare number', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  await expect(fetchOk('data/gpx-paths.json')).rejects.toThrow(/^404$/);
});

/**
 * The status as the Node scripts name it in messages of their own, which can go on past it, where a trailing space
 * would sit before the comma: `302, not a redirect` rather than `302 , not a redirect`.
 */
test('a status is named with its reason phrase, or as the bare number where the server sent none', () => {
  expect(httpStatus(new Response(null, { status: 503, statusText: 'Service Unavailable' }))).toBe(
    '503 Service Unavailable',
  );
  expect(httpStatus(new Response(null, { status: 302 }))).toBe('302');
});

test('a redirect is answered with where it goes, made absolute against the URL asked', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 302, headers: { location: '/download64' } }));

  vi.stubGlobal('fetch', fetch);
  await expect(redirectOf('https://www.pgsharp.com/download')).resolves.toBe('https://www.pgsharp.com/download64');
  expect(fetch).toHaveBeenCalledWith('https://www.pgsharp.com/download', { redirect: 'manual' });
});

test('a response that is not a redirect names its status', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 200, statusText: 'OK' }));
  await expect(redirectOf('https://example.com/latest')).rejects.toThrow(
    /^https:\/\/example\.com\/latest: 200 OK, not a redirect$/,
  );
});

test('a redirect without a `Location` is not one', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 302 }));
  await expect(redirectOf('https://example.com/latest')).rejects.toThrow(
    /^https:\/\/example\.com\/latest: 302, not a redirect$/,
  );
});

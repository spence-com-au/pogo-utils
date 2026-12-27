/**
 * What a failed fetch says, and when the game master is let go of. It is fetched once and held, but a fetch that failed
 * must not be: a rejected promise kept would answer every later call with the network as it was the first time, and
 * leave the page broken until it was reloaded.
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const data = { species: 'game master' };

/** The network, answering the game master unless a test scripts its next answer. */
const fetch = vi.fn<typeof globalThis.fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetch);
  fetch.mockImplementation(async () => Response.json(data));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

/** A fresh page's copy of the module, which holds nothing yet. */
async function load() {
  vi.resetModules();

  return import('./fetch.js');
}

test('a response that is not ok fails, naming the URL and the status', async () => {
  const { fetchBytes } = await load();

  fetch.mockResolvedValueOnce(new Response('', { status: 404, statusText: 'Not Found' }));

  await expect(fetchBytes('https://example.test/icon.png')).rejects.toThrow(
    /^https:\/\/example\.test\/icon\.png: 404 Not Found$/,
  );
});

/** HTTP/2 sends no reason phrase, and the status then ends the message rather than a space after it. */
test('a status without a reason phrase is named as the bare number', async () => {
  const { fetchBytes } = await load();

  fetch.mockResolvedValueOnce(new Response('', { status: 404 }));

  await expect(fetchBytes('https://example.test/icon.png')).rejects.toThrow(
    /^https:\/\/example\.test\/icon\.png: 404$/,
  );
});

test('the bytes of a response are read whole', async () => {
  const { fetchBytes } = await load();

  fetch.mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])));

  expect(await fetchBytes('https://example.test/icon.png')).toEqual(new Uint8Array([1, 2, 3]));
});

/**
 * What `fetchBytes` answers where the network begins an answer, sends each byte of `sent` 10 seconds after the last and
 * then ends it or, `stalling`, sends nothing for 15 seconds, all on fake timers. A call given up ends the answer as a
 * browser does.
 */
async function trickle(sent: number[], stalling: boolean) {
  let body: ReadableStreamDefaultController<Uint8Array> | undefined;

  fetch.mockImplementationOnce((_url, init) => {
    init?.signal?.addEventListener('abort', () => body?.error(init.signal?.reason));
    return Promise.resolve(new Response(new ReadableStream({ start: (controller) => void (body = controller) })));
  });

  const { fetchBytes } = await load();
  const bytes = fetchBytes('https://example.test/clip.h264');

  // Handled here, since it can fail before the test looks.
  bytes.catch(() => undefined);

  for (const byte of sent) {
    await vi.advanceTimersByTimeAsync(10_000);
    body?.enqueue(new Uint8Array([byte]));
  }

  if (stalling) {
    await vi.advanceTimersByTimeAsync(15_000);
  } else {
    body?.close();
  }

  return bytes;
}

test('a file is waited for as long as more of it arrives, and given up once nothing has for 15 seconds', async () => {
  vi.useFakeTimers();

  try {
    await expect(trickle([1, 2, 3], false)).resolves.toEqual(new Uint8Array([1, 2, 3]));
    expect(vi.getTimerCount(), 'no timer left behind').toBe(0);

    await expect(trickle([1, 2, 3], true)).rejects.toThrow('nothing arrived for 15 seconds');
  } finally {
    vi.useRealTimers();
  }
});

test('one file of many is waited for while another still arrives, and given up once none does', async () => {
  vi.useFakeTimers();

  try {
    const { untilSilent } = await load();
    const bodies: ReadableStreamDefaultController<Uint8Array>[] = [];

    const read = untilSilent((signal, hear) => {
      signal.addEventListener('abort', () => bodies.at(-1)?.error(signal.reason));

      const files = Array.from(
        { length: 3 },
        () => new Response(new ReadableStream({ start: (controller) => void bodies.push(controller) })),
      );

      return Promise.allSettled(files.map((file) => hear(file).text()));
    });

    const [quick, slow] = bodies;
    const dot = new TextEncoder().encode('.');

    // The slow one's first byte is 30 seconds in, twice what silence is given.
    for (const body of [quick, quick, slow]) {
      await vi.advanceTimersByTimeAsync(10_000);
      body?.enqueue(dot);
    }

    quick?.close();
    slow?.close();
    await vi.advanceTimersByTimeAsync(15_000);

    expect(await read).toEqual([
      { status: 'fulfilled', value: '..' },
      { status: 'fulfilled', value: '.' },
      { status: 'rejected', reason: new Error('nothing arrived for 15 seconds') },
    ]);
    expect(vi.getTimerCount(), 'no timer left behind').toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

test('the game master is fetched once, however many ask', async () => {
  const { gameData } = await load();

  expect(await Promise.all([gameData(), gameData()])).toEqual([data, data]);
  expect(await gameData()).toEqual(data);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('a game master that failed to arrive is fetched again by the next call', async () => {
  const { gameData } = await load();

  fetch.mockRejectedValueOnce(new Error('offline'));

  await expect(gameData()).rejects.toThrow('offline');
  await expect(gameData()).resolves.toEqual(data);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('a game master the server refused is fetched again by the next call', async () => {
  const { gameData } = await load();

  fetch.mockResolvedValueOnce(new Response('', { status: 503, statusText: 'Service Unavailable' }));

  await expect(gameData()).rejects.toThrow(/503 Service Unavailable/);
  await expect(gameData()).resolves.toEqual(data);
});

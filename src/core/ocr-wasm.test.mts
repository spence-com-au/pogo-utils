/**
 * The worker pool's two failure paths, which the corpus cannot reach: a real Tesseract neither traps on a capture nor
 * fails to load its model there. tesseract.js is stood in for, so these are claims about the pool and not the engine.
 */

import { afterEach, expect, test, vi } from 'vitest';

const { createWorker } = vi.hoisted(() => ({ createWorker: vi.fn() }));

vi.mock('tesseract.js', () => ({ createWorker, OEM: { LSTM_ONLY: 1 } }));

const { MODEL_SHA256, tesseractWasm } = await import('./ocr-wasm.mts');

/** The digest `crypto.subtle` answers for the model the check expects, or for one it does not. */
const digestOf = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16)).buffer;

/** A stand-in worker whose model hashes as asked and whose reads do as `recognize` says. */
const worker = (recognize: () => Promise<unknown>) => ({
  FS: () => Promise.resolve({ data: new Uint8Array(1) }),
  recognize,
  terminate: () => Promise.resolve(),
});

/** What tesseract.js is given to say how it comes by the model, and to tell of a failure. */
type Given = { cacheMethod: 'write' | 'refresh' | 'none'; errorHandler: (why: string) => void };

/** `createWorker` where the model does not load: `errorHandler` alone is told why, and nothing is ever answered. */
const unloadable =
  (why: string) =>
  (_langs: string, _oem: number, { errorHandler }: Given) => {
    errorHandler(why);

    return new Promise(() => {});
  };

/** How each worker started so far was told to come by the model. */
const cacheMethods = () => createWorker.mock.calls.map(([, , given]) => (given as Given).cacheMethod);

const image = { width: 1, height: 1, data: new Uint8Array(4) };

afterEach(() => {
  vi.restoreAllMocks();
  createWorker.mockReset();
});

/**
 * One worker, two reads: the second waits on the first's worker. The first traps, which replaces the worker for the
 * read waiting on it — and where that replacement cannot be made, the waiting read has to fail rather than wait on a
 * worker that will never come.
 */
test('a read waiting on a worker that traps and cannot be replaced fails rather than hangs', async () => {
  vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(digestOf(MODEL_SHA256));

  // A holder rather than a `let`, which the compiler would narrow to the `null` it starts as, the closure being opaque.
  const read: { trap?: (error: Error) => void } = {};
  createWorker
    .mockResolvedValueOnce(worker(() => new Promise((_, reject) => (read.trap = reject))))
    .mockRejectedValueOnce('the worker script did not load');

  const engine = tesseractWasm({ langPath: '.', workers: 1, cache: false });
  const first = engine.tsv(image, 7);

  // The first read has to have reached its worker, past the model's check, before there is a read to trap.
  await vi.waitFor(() => expect(read.trap).toBeDefined());
  const second = engine.tsv(image, 7);

  read.trap?.(new Error('RuntimeError: divide by zero'));

  await expect(first, 'a trap no longer reads as nothing read').resolves.toBe('');
  await expect(second).rejects.toThrow(/^could not load what reads the phone’s screen/);
});

test('an engine loaded ahead of its first read reads with the worker that started', async () => {
  vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(digestOf(MODEL_SHA256));
  createWorker.mockResolvedValue(worker(() => Promise.resolve({ data: { tsv: 'read' } })));

  const engine = tesseractWasm({ langPath: '.', workers: 2, cache: false });

  await engine.load();
  expect(createWorker).toHaveBeenCalledTimes(1);
  await expect(engine.tsv(image, 7)).resolves.toBe('read');
  expect(createWorker).toHaveBeenCalledTimes(1);
});

test('an engine whose worker script does not load says so, though tesseract.js gives no reason', async () => {
  createWorker.mockRejectedValue(undefined);

  await expect(tesseractWasm({ langPath: '.', workers: 1, cache: false }).load()).rejects.toMatchObject({
    message: expect.stringMatching(/^could not load what reads the phone’s screen/),
    cause: { message: 'its worker’s script did not load' },
  });

  // From a blob, the page would be told of it in the browser's words as well.
  expect(createWorker.mock.calls[0]?.[2]).toMatchObject({ workerBlobURL: false });
});

test('a model that is not the pinned one is refused before anything is read with it', async () => {
  vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(digestOf('00'.repeat(32)));
  createWorker.mockResolvedValue(worker(() => Promise.resolve({ data: { tsv: 'read' } })));

  const engine = tesseractWasm({ langPath: 'somewhere', workers: 1, cache: false });

  await expect(engine.tsv(image, 7)).rejects.toThrow(/somewhere is not tessdata_fast 4.1.0’s/);
});

/** Tesseract can crash on a damaged copy, so only `refresh`, which reads none, gets past it. */
test('a kept copy that is damaged is fetched again, and one that is not is read', async () => {
  const [good, damaged] = [new Uint8Array([1]), new Uint8Array([0])];
  let kept = damaged;

  vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (_algorithm, bytes) =>
    digestOf((bytes as Uint8Array)[0] === 1 ? MODEL_SHA256 : '00'.repeat(32)),
  );
  createWorker.mockImplementation(async (langs: string, oem: number, given: Given) => {
    if (given.cacheMethod === 'write' && kept === damaged) {
      return unloadable('RuntimeError: Aborted()')(langs, oem, given);
    }

    kept = good;

    return { ...worker(() => Promise.resolve({ data: { tsv: 'read' } })), FS: async () => ({ data: kept }) };
  });

  const visit = () => tesseractWasm({ langPath: '.', workers: 1, cache: async () => kept }).tsv(image, 7);

  await expect(visit()).resolves.toBe('read');
  await expect(visit()).resolves.toBe('read');
  expect(cacheMethods()).toStrictEqual(['refresh', 'write']);
});

test.each([
  ['nothing is kept yet', () => Promise.resolve(undefined)],
  ['the browser refuses storage', () => Promise.reject(new Error('denied'))],
])('the model is fetched where %s', async (_when, cache) => {
  vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(digestOf(MODEL_SHA256));
  createWorker.mockResolvedValue(worker(() => Promise.resolve({ data: { tsv: 'read' } })));

  await expect(tesseractWasm({ langPath: '.', workers: 1, cache }).tsv(image, 7)).resolves.toBe('read');
  expect(cacheMethods()).toStrictEqual(['refresh']);
});

test('a model that cannot be downloaded fails the read, and the next read tries again', async () => {
  vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(digestOf(MODEL_SHA256));
  createWorker
    .mockImplementationOnce(unloadable('TypeError: Failed to fetch'))
    .mockResolvedValueOnce(worker(() => Promise.resolve({ data: { tsv: 'read' } })));

  const engine = tesseractWasm({ langPath: '.', workers: 1, cache: async () => undefined });

  await expect(engine.tsv(image, 7)).rejects.toThrow(/^could not load what reads the phone’s screen/);
  await expect(engine.tsv(image, 7)).resolves.toBe('read');
});

/** With no handler to tell of a read that failed, tesseract.js throws it where nothing can catch it. */
test('a read that traps is told to a handler, and still reads as nothing read', async () => {
  vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(digestOf(MODEL_SHA256));
  createWorker.mockImplementationOnce(async (_langs: string, _oem: number, { errorHandler }: Given) =>
    worker(async () => {
      errorHandler('RuntimeError: divide by zero');
      throw new Error('RuntimeError: divide by zero');
    }),
  );

  await expect(tesseractWasm({ langPath: '.', workers: 1, cache: false }).tsv(image, 7)).resolves.toBe('');
});

/**
 * Every read queued behind a worker that cannot be had, rather than the one at the front: a first spawn that fails
 * leaves no worker alive or starting, and nothing would ever hand the rest of the queue one.
 */
test('every read queued behind a worker that cannot be started fails, not just the first', async () => {
  createWorker.mockImplementation(unloadable('TypeError: Failed to fetch'));

  const engine = tesseractWasm({ langPath: '.', workers: 1, cache: false });
  const reads = [engine.tsv(image, 7), engine.tsv(image, 7), engine.tsv(image, 7)];

  for (const read of reads) {
    await expect(read).rejects.toThrow(/^could not load what reads the phone’s screen/);
  }
});

/** The same after a trap, where the read at the front of the queue gets the replacement and the rest are behind it. */
test('every read queued behind a worker that traps and cannot be replaced fails', async () => {
  vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(digestOf(MODEL_SHA256));

  const read: { trap?: (error: Error) => void } = {};
  createWorker
    .mockResolvedValueOnce(worker(() => new Promise((_, reject) => (read.trap = reject))))
    .mockImplementation(unloadable('TypeError: Failed to fetch'));

  const engine = tesseractWasm({ langPath: '.', workers: 1, cache: false });
  const first = engine.tsv(image, 7);

  await vi.waitFor(() => expect(read.trap).toBeDefined());
  const queued = [engine.tsv(image, 7), engine.tsv(image, 7)];

  read.trap?.(new Error('RuntimeError: divide by zero'));

  await expect(first).resolves.toBe('');

  for (const behind of queued) {
    await expect(behind).rejects.toThrow(/^could not load what reads the phone’s screen/);
  }
});

/**
 * A read that fails for any other reason is thrown, and its worker is not handed the next read: whatever left it
 * failing may have left it broken, and telling the two apart by the error's wording is not something to rely on.
 */
test('a worker whose read fails is replaced, not handed the next read', async () => {
  vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(digestOf(MODEL_SHA256));
  createWorker
    .mockResolvedValueOnce(worker(() => Promise.reject(new Error('something unforeseen'))))
    .mockResolvedValueOnce(worker(() => Promise.resolve({ data: { tsv: 'read' } })));

  const engine = tesseractWasm({ langPath: '.', workers: 1, cache: false });

  await expect(engine.tsv(image, 7)).rejects.toThrow(/something unforeseen/);
  await expect(engine.tsv(image, 7), 'the failed worker was handed the next read').resolves.toBe('read');
  expect(createWorker).toHaveBeenCalledTimes(2);
});

/** Stopping the engine stops the worker part way through a read too, and fails the reads waiting for it. */
test('terminating stops a worker that is reading, not only the idle ones', async () => {
  vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(digestOf(MODEL_SHA256));

  const reading = { started: false };
  const busy = {
    ...worker(() => {
      reading.started = true;

      return new Promise(() => {});
    }),
    terminate: vi.fn(() => Promise.resolve()),
  };
  createWorker.mockResolvedValueOnce(busy);

  const engine = tesseractWasm({ langPath: '.', workers: 1, cache: false });
  void engine.tsv(image, 7);
  await vi.waitFor(() => expect(reading.started).toBe(true));
  const queued = engine.tsv(image, 7);

  await engine.terminate();

  expect(busy.terminate, 'the worker part way through a read was left running').toHaveBeenCalled();
  await expect(queued).rejects.toThrow(/stopped/);
});

/**
 * A worker that fails while its model is being checked is stopped, being in no pool anything else could stop it from.
 */
test('a worker whose model cannot be checked is stopped, not left running', async () => {
  vi.spyOn(crypto.subtle, 'digest').mockRejectedValue(new Error('no digest'));

  const checked = {
    ...worker(() => Promise.resolve({ data: { tsv: 'read' } })),
    terminate: vi.fn(() => Promise.resolve()),
  };
  createWorker.mockResolvedValueOnce(checked);

  const engine = tesseractWasm({ langPath: '.', workers: 1, cache: false });

  await expect(engine.tsv(image, 7)).rejects.toThrow(/no digest/);
  expect(checked.terminate, 'the worker whose check failed was left running').toHaveBeenCalled();
});

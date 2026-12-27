/**
 * What the pages fetch alike: a file's bytes, and the vended game master, fetched once for every page that reads the
 * screen against it. Apart from `ocr.ts`, so that a page wanting the game master alone brings no OCR with it: the
 * Battle page's own thread reads it, and leaves the reading to the battle's Worker.
 */

import { said } from '../../errors.js';
import { fetchOk as fetchStatus, PATIENCE_MS } from '../fetch-ok.mts';
import { GAME_MASTER } from '../../generated.js';
import { type GameData } from '../game-master.mts';

/** The shared `fetchOk`, naming the URL in whatever it throws: the readers that call it report a failure as thrown. */
export async function fetchOk(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetchStatus(url, init);
  } catch (e) {
    throw new Error(`${url}: ${said(e)}`, { cause: e });
  }
}

/**
 * What `read` makes of the files it fetches with the `signal` it is given. That gives up once nothing has arrived for
 * `PATIENCE_MS` of any response passed through `hear`, before the first answer or part-way through one, rather than
 * once the whole has taken that long, which a slow connection can need a minute for.
 */
export async function untilSilent<Value>(
  read: (signal: AbortSignal, hear: (response: Response) => Response) => Promise<Value>,
): Promise<Value> {
  const stalled = new AbortController();
  const giveUp = () => stalled.abort(new Error(`nothing arrived for ${PATIENCE_MS / 1000} seconds`));
  let patience = setTimeout(giveUp, PATIENCE_MS);

  const hear = ({ body }: Response) => {
    const heard = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        clearTimeout(patience);
        patience = setTimeout(giveUp, PATIENCE_MS);
        controller.enqueue(chunk);
      },
    });

    return new Response(body?.pipeThrough(heard));
  };

  try {
    return await read(stalled.signal, hear);
  } finally {
    clearTimeout(patience);
  }
}

/** What `url` serves, the bytes of it, `untilSilent`: the demo phone's recorded battle is 5 MB. */
export const fetchBytes = (url: string): Promise<Uint8Array> =>
  untilSilent(async (signal, hear) => new Uint8Array(await hear(await fetchOk(url, { signal })).arrayBuffer()));

/**
 * `make`, run by the first call with its arguments, and the promise it made answered to every call after. A promise
 * that rejected is let go, so the next call runs `make` again rather than answering every later one with the network
 * as it was the first time.
 */
export function once<Args extends unknown[], Value>(
  make: (...args: Args) => Promise<Value>,
): (...args: Args) => Promise<Value> {
  let kept: Promise<Value> | null = null;

  return (...args) => {
    if (kept === null) {
      const promise = (kept = make(...args));

      promise.catch(() => {
        if (kept === promise) {
          kept = null;
        }
      });
    }

    return kept;
  };
}

/**
 * The vended game master, fetched once for every page that needs it: the battle tool reads the screen against it, and
 * the export's rows and the Search page's pictures are named from it.
 */
export const gameData = once(async (): Promise<GameData> => {
  const response = await fetchOk(GAME_MASTER, { signal: AbortSignal.timeout(PATIENCE_MS) });

  return response.json() as Promise<GameData>;
});

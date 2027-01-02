/**
 * What a caught value has to say. `catch` binds `unknown`, and a `throw` is not obliged to have thrown an `Error` — so
 * the places that report a failure ask rather than assume, and a thrown string reads as itself instead of `undefined`.
 */
export const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** `text` with a full stop, unless it ends a sentence already, as a browser's own message may and a question does. */
export const sentence = (text: string) => (/[.?!]$/.test(text) ? text : `${text}.`);

/**
 * What to tell the reader of storage that is full or blocked, or null for any other failure. By the exception's name,
 * since its message is the browser's own and names the call that failed.
 */
export function storageRefusal(e: unknown): string | null {
  switch (e instanceof Error ? e.name : null) {
    case 'QuotaExceededError':
      return 'This browser has no room to save that.';

    case 'SecurityError':
      return 'This browser is not letting the site save anything.';

    default:
      return null;
  }
}

/**
 * A failure as one line, cause and all, for what may be a `fetch` that failed under Node, where `said` is not enough.
 * `fetch` says only `fetch failed` for everything that goes wrong below HTTP and hangs the real reason off `cause` —
 * where a connect failure puts an `AggregateError` whose own message is empty and whose `errors` hold one entry per
 * address tried, so `message` alone names nothing anyone can act on.
 *
 * Dropped as a repeat only where the message above quotes a cause whole, as `LoginRefused` quotes its own; one that
 * merely reads as a fragment of an earlier message is its own reason and is kept. `cause` is writable, so the walk
 * stops at a link it has already seen rather than circling forever in a watcher nobody is watching.
 */
export function messageOf(error: unknown): string {
  const messages: string[] = [];
  const walked = new Set<unknown>();

  for (let link: unknown = error; link instanceof Error && !walked.has(link); link = link.cause) {
    walked.add(link);

    const text =
      link instanceof AggregateError
        ? [...new Set(link.errors.filter((inner) => inner instanceof Error).map((inner) => inner.message))].join(', ')
        : link.message;

    if (text && !messages.some((earlier) => earlier === text || earlier.endsWith(`: ${text}`))) {
      messages.push(text);
    }
  }

  return messages.join(': ') || String(error);
}

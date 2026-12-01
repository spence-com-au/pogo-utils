/**
 * One choice kept in `localStorage` for the next visit, such as the order a list was last sorted in. Kept as JSON, as
 * every value under `KEY_PREFIX` is, since `src/backup.ts` parses each one it carries and skips what does not parse.
 */

/** The choice as storage holds it, or null where it holds none `isChoice` takes or will not answer. */
export function loadChoice<T>(key: string, isChoice: (value: unknown) => value is T): T | null {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');

    return isChoice(stored) ? stored : null;
  } catch {
    return null;
  }
}

/** Keeps the choice for the next visit. A refusal costs only that, so it is not reported. */
export function storeChoice(key: string, choice: string): void {
  try {
    localStorage.setItem(key, JSON.stringify(choice));
  } catch {
    // Nothing to tell: the page goes by the choice either way, and only the next visit forgets it.
  }
}

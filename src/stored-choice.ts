/**
 * One choice kept in `localStorage` for the next visit, such as the release last acknowledged or the Search panels
 * last folded. Kept as JSON, as every value under `KEY_PREFIX` is, since `src/backup.ts` parses each one it carries and
 * skips what does not parse.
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

/** Keeps the choice for the next visit, answering whether it was written; a caller that can go without ignores it. */
export function storeChoice(key: string, choice: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(choice));

    return true;
  } catch {
    return false;
  }
}

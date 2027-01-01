/**
 * The order the reader has put the costumes of an entry form in, where they have moved one. Until then they are in the
 * order `costumesOf` works out from the export, which can be off where a Pokémon has been transferred, and nothing else
 * says what the game's is.
 */

import { loadChoice, storeChoice } from '../stored-choice.js';

/** Where the orders are stored: the keys of an entry form's costumes, first to last, by the key of the form. */
export const COSTUME_ORDER_KEY = 'pokedex:costume-order';

type Orders = Readonly<Record<string, readonly string[]>>;

const isOrders = (value: unknown): value is Orders =>
  typeof value === 'object' &&
  value !== null &&
  Object.values(value).every((keys) => Array.isArray(keys) && keys.every((key) => typeof key === 'string'));

const loadOrders = (): Orders => loadChoice(COSTUME_ORDER_KEY, isOrders) ?? {};

/** The reader's order for the costumes of `form`, empty where they have moved none. */
export const loadCostumeOrder = (form: string): readonly string[] => loadOrders()[form] ?? [];

/** Keeps an order for the costumes of `form`, or none where it is empty, answering whether that was written. */
export const storeCostumeOrder = (form: string, keys: readonly string[]): boolean =>
  storeChoice(COSTUME_ORDER_KEY, { ...loadOrders(), [form]: keys });

/**
 * The costumes of a form in the reader's `order`, given them as they were `workedOut`. One the order does not have, as
 * one registered since, goes after every one worked out to be ahead of it, which puts a new one at the end of those the
 * game numbers or of those that are forms. One the export no longer has keeps its place, for when it has it again.
 */
export function inReadersOrder(workedOut: readonly string[], order: readonly string[]): string[] {
  const all = [...order];

  for (const [at, key] of workedOut.entries()) {
    if (!all.includes(key)) {
      const ahead = workedOut.slice(0, at);

      all.splice(all.findLastIndex((one) => ahead.includes(one)) + 1, 0, key);
    }
  }

  return all;
}

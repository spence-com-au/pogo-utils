/**
 * How a vend writes a file and what it says of it on stdout: what the file holds, whether this run changed it, and a
 * line for each thing added, removed or changed. `vend.yaml` pushes a vend straight to `master`, so its log is where a
 * change is read without the diff, which for the game master can be thousands of lines.
 */

import { said } from '../../errors.ts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import prettier from 'prettier';

/** How many of one kind of change are named, the rest being counted: a field given to every form changes all 1,481. */
const NAMED = 20;

/**
 * Says what `file`, or a directory, `holds` and whether the run `changed` it, with `changes` a line each under it. On
 * stdout, where progress and failures go to stderr.
 */
export function report(file: string, holds: string, changed: boolean, changes: readonly string[] = []): void {
  console.log([`${file}: ${changed ? 'changed' : 'unchanged'}, ${holds}`, ...changes].join('\n  '));
}

/**
 * Writes `text`, which is JSON, to `file` and reports it, `compare` giving a line for each difference between what the
 * file held and what it holds now. Both are read from the file's text, since a field that is `undefined` in memory and
 * absent from the JSON is no change.
 *
 * A comparison that throws is reported in place of the changes rather than failing the vend: the file may have been
 * left with conflict markers, or written before the code came to keep another field, and vending it again is what mends
 * either.
 */
export function vendText<T>(
  file: string,
  text: string,
  holds: string,
  compare: (was: T, is: T) => readonly string[] = () => [],
): void {
  const before = existsSync(file) ? readFileSync(file, 'utf8') : null;
  let changes: readonly string[] = [];

  writeFileSync(file, text);

  if (before !== null && before !== text) {
    try {
      changes = compare(JSON.parse(before) as T, JSON.parse(text) as T);
    } catch (error) {
      // On one line, where a failure to parse quotes the lines it failed on.
      changes = [`not compared with what it held: ${said(error).replaceAll(/\s+/g, ' ')}`];
    }
  }

  report(file, holds, before !== text, changes);
}

/**
 * `value` as the text of `file`: JSON, through Prettier's own config rather than a width written down twice, so that
 * what a workflow commits passes `lint:prettier`. Prettier keeps an object it finds already broken over lines, so an
 * `indent` is what gives each entry of a list a line per field.
 */
export async function jsonFor(file: string, value: unknown, indent?: number): Promise<string> {
  const options = await prettier.resolveConfig(file);

  return prettier.format(JSON.stringify(value, null, indent), { ...options, filepath: file });
}

/** A line for each of `items`, after `what` became of it, and one counting those past `NAMED`. */
export function itemised(what: string, items: readonly string[]): string[] {
  const rest = items.length - NAMED;

  return [...items.slice(0, NAMED), ...(rest > 0 ? [`and ${rest} more`] : [])].map((item) => `${what}: ${item}`);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Each of a list as the report names it: a string as it is, and anything with a `name`, as a move, by that. */
const namesIn = (list: readonly unknown[]) =>
  list.flatMap((one) => (isObject(one) ? one.name : one)).filter((name) => typeof name === 'string');

/** What a field went from and to: what a list gained and lost, or nothing where there is no short way to say. */
function movedFrom(from: unknown, to: unknown): string[] {
  const [before, after] = [from ?? [], to ?? []];

  if (Array.isArray(before) && Array.isArray(after)) {
    const [was, is] = [namesIn(before), namesIn(after)];

    return [
      ...is.filter((name) => !was.includes(name)).map((name) => `+${name}`),
      ...was.filter((name) => !is.includes(name)).map((name) => `-${name}`),
    ];
  }

  if (isObject(from) && isObject(to)) {
    return [`(${fieldsMoved(from, to)})`];
  }

  return typeof (from ?? '') === 'object' || typeof (to ?? '') === 'object'
    ? []
    : [`${from ?? 'none'} → ${to ?? 'none'}`];
}

/** The fields in which `from` and `to` differ: `attack 166 → 170, moves +Blast Burn -Ember, heights`. */
function fieldsMoved(from: Record<string, unknown>, to: Record<string, unknown>): string {
  return [...new Set([...Object.keys(from), ...Object.keys(to)])]
    .filter((field) => !isDeepStrictEqual(from[field], to[field]))
    .map((field) => [field, ...movedFrom(from[field], to[field])].join(' '))
    .join(', ');
}

/**
 * A line for each `what` that `next` adds to `previous`, drops from it or holds differently, each called what `nameOf`
 * calls it. Told apart by key, so that an event whose name alone moved is one that changed.
 */
export function changesOf<T>(
  what: string,
  previous: ReadonlyMap<string, T>,
  next: ReadonlyMap<string, T>,
  nameOf: (key: string, value: T) => string = (key) => key,
): string[] {
  const only = (one: ReadonlyMap<string, T>, other: ReadonlyMap<string, T>) =>
    [...one].filter(([key]) => !other.has(key)).map(([key, value]) => nameOf(key, value));

  const changed = [...next].flatMap(([key, value]) => {
    const was = previous.get(key);

    return was === undefined || isDeepStrictEqual(was, value)
      ? []
      : [isObject(was) && isObject(value) ? `${nameOf(key, value)}, ${fieldsMoved(was, value)}` : nameOf(key, value)];
  });

  return [
    ...itemised(`added ${what}`, only(next, previous)),
    ...itemised(`removed ${what}`, only(previous, next)),
    ...itemised(`changed ${what}`, changed),
  ];
}

/**
 * The value kinds a call's brackets are read as, every spelling and every refusal, pinned here apart from the atoms that
 * lean on them.
 *
 * The dates are built with the local `Date` constructor rather than written as instants, since a date range is in the
 * reader's own time zone: the expectations move with the zone the suite runs in exactly as the reader does.
 */

import { expect, test } from 'vitest';

import { among, dateRange, holds, numberRange, numberRangeUpTo, text } from './kinds.js';

/** Local midnight on a day, as a date range bounds it. */
const day = (year: number, month: number, date = 1) => new Date(year, month - 1, date).getTime();

/** Why a kind refused a value, where it was meant to. */
function refusal(kind: (value: string) => unknown, value: string): string {
  try {
    kind(value);
  } catch (error) {
    return (error as Error).message;
  }

  throw new Error(`\`${value}\` was expected to be refused and was not`);
}

test('a text value is folded to its needle with one space between its words', () => {
  expect(text('Gofest  2026')).toBe('gofest 2026');
  expect(text('Alóla')).toBe('alola');
  expect(text("Pa'u")).toBe('pau');
  expect(refusal(text, '-')).toBe('`-` has no letter or digit to look for');
});

test('a needle is among a row’s names by all of them, none of them or only some', () => {
  expect(among('cap', ['Gofest 2026 Cap Red', 'Gofest 2026 Cap Yellow'])).toBe(true);
  expect(among('red', ['Gofest 2026 Cap Red', 'Gofest 2026 Cap Yellow'])).toBe(null);
  expect(among('holiday', ['Gofest 2026 Cap Red'])).toBe(false);
  expect(among('gofest2026', ['Gofest 2026 Cap Red'])).toBe(false);
  expect(among('anything', [])).toBe(false);
  expect(among('anything', null)).toBe(null);
});

test('a number range is read in every spelling it takes', () => {
  expect(numberRange('44')).toEqual({ from: 44, to: 44 });
  expect(numberRange('40-45')).toEqual({ from: 40, to: 45 });
  expect(numberRange('40-')).toEqual({ from: 40, to: null });
  expect(numberRange('-40')).toEqual({ from: null, to: 40 });
  expect(numberRange('40..45')).toEqual({ from: 40, to: 45 });
  expect(numberRange('40..')).toEqual({ from: 40, to: null });
  expect(numberRange('..40')).toEqual({ from: null, to: 40 });
  expect(numberRange('0')).toEqual({ from: 0, to: 0 });
  expect(numberRange('15-15')).toEqual({ from: 15, to: 15 });
});

test('a number range that runs backwards or holds no number is refused', () => {
  // Not turned round as the game's own spans are, and not the game's `{N}-0` either, which opens the top.
  expect(refusal(numberRange, '45-40')).toBe('`45-40` runs backwards. Try `40-45`');
  expect(refusal(numberRange, '45..40')).toBe('`45..40` runs backwards. Try `40..45`');
  expect(refusal(numberRange, '15-0')).toBe('`15-0` runs backwards. Try `0-15`');

  for (const value of ['abc', '-', '..', '4.5', '40...45', '40--45', '40-45-', '40 - 45', '+40', '40-..45']) {
    expect(refusal(numberRange, value)).toBe(
      `\`${value}\` is not a number or a range of them, such as \`40-45\` or \`40..\``,
    );
  }
});

test('a number range with a top refuses an end past it, giving the range', () => {
  const iv = numberRangeUpTo(15, 'One IV');

  for (const value of ['0', '15', '0-15', '15-', '-15', '..15', '0..']) {
    expect(() => iv(value)).not.toThrow();
  }

  expect(iv('14..')).toEqual({ from: 14, to: null });

  for (const value of ['16', '16-', '0-16', '..16', '16..20', '99']) {
    expect(refusal(iv, value)).toBe(`One IV runs from 0 to 15, so \`${value}\` is out of range`);
  }

  // A value that is no range at all, or one backwards, is refused for that before its ends are looked at.
  expect(refusal(iv, 'abc')).toMatch(/is not a number or a range/);
  expect(refusal(iv, '20-16')).toBe('`20-16` runs backwards. Try `16-20`');
});

test('a span holds a number between its ends, both included, and an open end holds everything past it', () => {
  expect(holds({ from: 37, to: 44 }, 37)).toBe(true);
  expect(holds({ from: 37, to: 44 }, 44)).toBe(true);
  expect(holds({ from: 37, to: 44 }, 36)).toBe(false);
  expect(holds({ from: 37, to: 44 }, 45)).toBe(false);
  expect(holds({ from: 44, to: null }, 45)).toBe(true);
  expect(holds({ from: 44, to: null }, 43)).toBe(false);
  expect(holds({ from: null, to: 1 }, 0)).toBe(true);
  expect(holds({ from: null, to: 1 }, 2)).toBe(false);
  expect(holds({ from: null, to: null }, 0)).toBe(true);
});

test('a date stands for its whole year, month or day', () => {
  expect(dateRange('2024')).toEqual({ from: day(2024, 1), before: day(2025, 1) });
  expect(dateRange('2024-06')).toEqual({ from: day(2024, 6), before: day(2024, 7) });
  expect(dateRange('2024-06-15')).toEqual({ from: day(2024, 6, 15), before: day(2024, 6, 16) });

  // The ends of a month and a year roll over into the next.
  expect(dateRange('2024-12')).toEqual({ from: day(2024, 12), before: day(2025, 1) });
  expect(dateRange('2024-06-30')).toEqual({ from: day(2024, 6, 30), before: day(2024, 7, 1) });
  expect(dateRange('2024-02-29')).toEqual({ from: day(2024, 2, 29), before: day(2024, 3, 1) });
});

test('a date range is read in every spelling it takes, a partial date covering its span at both ends', () => {
  expect(dateRange('2024-06-01..2024-06-30')).toEqual({ from: day(2024, 6, 1), before: day(2024, 7, 1) });
  expect(dateRange('2024..2025')).toEqual({ from: day(2024, 1), before: day(2026, 1) });
  expect(dateRange('2024..2024-06')).toEqual({ from: day(2024, 1), before: day(2024, 7) });
  expect(dateRange('2024-06..2024')).toEqual({ from: day(2024, 6), before: day(2025, 1) });
  expect(dateRange('2024-06-15..')).toEqual({ from: day(2024, 6, 15), before: null });
  expect(dateRange('2024..')).toEqual({ from: day(2024, 1), before: null });
  expect(dateRange('..2024-06')).toEqual({ from: null, before: day(2024, 7) });
  expect(dateRange('..2024-06-15')).toEqual({ from: null, before: day(2024, 6, 16) });
  expect(dateRange('2024-06-15..2024-06-15')).toEqual({ from: day(2024, 6, 15), before: day(2024, 6, 16) });
});

test('a date range separated by `-` is refused with the `..` it wants', () => {
  // `caught` would otherwise have to guess where one date stops and the next starts.
  expect(refusal(dateRange, '2024-06-01-2024-06-30')).toBe(
    'A date range takes `..` between its dates, as in `2024-06-01..2024-06-30`',
  );
  expect(refusal(dateRange, '2024-2025')).toBe('A date range takes `..` between its dates, as in `2024..2025`');
  expect(refusal(dateRange, '2024-06-2025')).toBe('A date range takes `..` between its dates, as in `2024-06..2025`');
});

test('a date range that runs backwards is refused', () => {
  expect(refusal(dateRange, '2024-07..2024-06')).toBe('`2024-07..2024-06` runs backwards. Try `2024-06..2024-07`');
  expect(refusal(dateRange, '2025..2024-12-31')).toBe('`2025..2024-12-31` runs backwards. Try `2024-12-31..2025`');
});

test('a date that is not in the calendar is refused rather than rolled over', () => {
  for (const value of ['2024-13', '2024-00', '2024-02-30', '2023-02-29', '2024-06-31', '2024-06-00', '0099']) {
    expect(refusal(dateRange, value)).toBe(`\`${value}\` is not a date`);
  }

  // Either end of a range is held to the same.
  expect(refusal(dateRange, '2024-06-01..2024-06-31')).toBe('`2024-06-31` is not a date');
});

test('a date range that is not one is refused', () => {
  for (const value of ['abc', '..', '24', '2024-6', '2024-06-1', '2024/06', '-2024', '2024...2025', '2024 .. 2025']) {
    expect(refusal(dateRange, value)).toBe(
      `\`${value}\` is not a date or a range of them, such as \`2024-06\` or \`2024-06-01..2024-06-15\``,
    );
  }
});

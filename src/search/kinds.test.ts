/**
 * The value kinds an atom's brackets are read as, every spelling and every refusal, pinned here apart from the atoms
 * that lean on them.
 *
 * The dates are built with the local `Date` constructor rather than written as instants, since a date range is in the
 * reader's own time zone: the expectations move with the zone they are built in exactly as the reader does. So every
 * test that reaches the calendar runs in each zone `testEveryZone` sweeps, building its dates inside the sweep, and a
 * range worked out in one zone's days fails in the others.
 */

import { expect, test } from 'vitest';

import { siteGameMaster } from '../testing/game-master.mts';
import { testEveryZone } from '../testing/zones.js';
import { NAMES } from '../inventory/country.mts';
import { among, countryName, dateRange, holds, levelRange, numberRangeUpTo, same, startsWord, text } from './kinds.js';

/** Local midnight on a day, or its first moment where the clocks skip midnight, as a date range bounds it. */
const day = (year: number, month: number, date = 1) => new Date(year, month - 1, date).getTime();

/** An hour, in the milliseconds a date range is bounded in. */
const HOUR = 3_600_000;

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
  expect(text('Hey!Yo')).toBe('hey yo');
});

test('a text value of nothing but signs is looked for as typed, and one of nothing but brackets is refused', () => {
  expect(text('☆☆')).toBe('☆☆');
  expect(text('☆ (☂)')).toBe('☆ ☂');
  expect(refusal(text, '()')).toBe('`()` has nothing to look for');
});

test('a needle is among a row’s names by all of them, none of them or only some', () => {
  expect(among('cap', ['Gofest 2026 Cap Red', 'Gofest 2026 Cap Yellow'])).toBe(true);
  expect(among('red', ['Gofest 2026 Cap Red', 'Gofest 2026 Cap Yellow'])).toBe(null);
  expect(among('holiday', ['Gofest 2026 Cap Red'])).toBe(false);
  expect(among('gofest2026', ['Gofest 2026 Cap Red'])).toBe(false);
  expect(among('anything', [])).toBe(false);

  // Two spellings of one name are one name, which either of them finds.
  expect(among('clone', [['Clone', 'Copy 2019']])).toBe(true);
  expect(among('copy', [['Clone', 'Copy 2019']])).toBe(true);
  expect(among('copy', [['Clone', 'Copy 2019'], 'Holiday 2016'])).toBe(null);
  expect(among('clone', [['Clone', 'Copy 2019']], true)).toBe(true);
  expect(among('copy', [['Clone', 'Copy 2019']], true)).toBe(false);

  // A hyphen in a name is typed as itself, as a space or not at all, where a space in one is always typed.
  for (const typed of ['ho-oh', 'ho oh', 'hooh']) {
    expect([typed, among(text(typed), ['Ho-Oh']), among(text(typed), ['Hoothoot'])]).toEqual([typed, true, false]);
  }

  expect([among(text('all stars'), ['Toyama All-Stars 2026']), among('stars2026', ['Toyama All-Stars 2026'])]).toEqual([
    true,
    false,
  ]);

  // Signs alone are looked for as typed, where folded they would be part of every name.
  expect(among('☆', ['Ace ☆☆'])).toBe(true);
  expect(among('☆', ['Ace'])).toBe(false);
  expect(among('☆ ☂', ['☆&☂'], true)).toBe(true);
  expect(among('☆', ['☆☆'], true)).toBe(false);

  // A row that cannot say is unsure, however it is asked.
  expect(among('anything', null)).toBe(null);
});

test('an exact name is the whole of it, folded, and an emoji the fold leaves nothing of is compared as typed', () => {
  expect(same('Keep', 'keep')).toBe(true);
  expect(same('Keepers', 'keep')).toBe(false);
  expect(same('Mr. Mime', 'mrmime')).toBe(true);

  expect(same('🔥', '🔥')).toBe(true);
  expect(same('🔥🔥', '🔥')).toBe(false);
  expect(same('Keep 🔥', '🔥')).toBe(false);
  expect(same('🌊', '🔥')).toBe(false);
  expect(same('', '🔥')).toBe(false);
});

test('a name starts with what was typed at any word in it, and nowhere else', () => {
  expect(['korea', 'south', 'South K'].map((typed) => startsWord('South Korea', typed))).toEqual([true, true, true]);
  expect(startsWord('Australia', 'us')).toBe(false);
  expect(startsWord('Guinea-Bissau', 'bissau')).toBe(true);
  expect(startsWord('Türkiye', 'turk')).toBe(true);
});

test('an everyday name of a country is read as the name it has here, and any other as typed', () => {
  expect(['UK', 'us', 'USA', 'America', 'uae', 'Turkey'].map(countryName)).toEqual([
    'United Kingdom',
    'United States',
    'United States',
    'United States',
    'United Arab Emirates',
    'Türkiye',
  ]);
  expect(['jap', 'Japan', 'u', 'american'].map(countryName)).toEqual(['jap', 'Japan', 'u', 'american']);

  // A letter more finds the countries an everyday name leaves out.
  const found = (typed: string) => [...NAMES.values()].filter((name) => startsWord(name, countryName(typed)));

  expect(['us', 'america', 'uk'].map(found)).toEqual([['United States'], ['United States'], ['United Kingdom']]);
  expect(['us v', 'american', 'ukr'].map((typed) => [...new Set(found(typed))])).toEqual([
    ['US Virgin Islands'],
    ['American Samoa'],
    ['Ukraine'],
  ]);

  // Each is a country a Pokémon can be caught in, or it would find none.
  expect([...NAMES.values()]).toEqual(
    expect.arrayContaining(['United Kingdom', 'United States', 'United Arab Emirates', 'Türkiye']),
  );
});

const numberRange = numberRangeUpTo(45, 'An IV total');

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
  expect(refusal(iv, 'abc')).toBe('`abc` is not a number or a range of them, such as `10-15` or `10..`');
  expect(refusal(iv, '20-16')).toBe('`20-16` runs backwards. Try `16-20`');
});

test.each([15, 45])('every example given of a number range up to %i is one it reads', (most) => {
  const range = numberRangeUpTo(most, 'It');
  const examples = `${refusal(range, 'abc')} ${range.help}`.match(/`\d[^`]*`/g) ?? [];

  expect(examples).toHaveLength(3);

  for (const example of examples) {
    expect(() => range(example.slice(1, -1)), example).not.toThrow();
  }
});

test('a level range takes halves in every spelling a number range does', () => {
  expect(levelRange('40')).toEqual({ from: 40, to: 40 });
  expect(levelRange('20.5')).toEqual({ from: 20.5, to: 20.5 });
  expect(levelRange('40-')).toEqual({ from: 40, to: null });
  expect(levelRange('-20.5')).toEqual({ from: null, to: 20.5 });
  expect(levelRange('30-35.5')).toEqual({ from: 30, to: 35.5 });
  expect(levelRange('20.5..30')).toEqual({ from: 20.5, to: 30 });
  expect(levelRange('40.5..')).toEqual({ from: 40.5, to: null });
  expect(levelRange('..1.5')).toEqual({ from: null, to: 1.5 });
  expect(levelRange('1-51')).toEqual({ from: 1, to: 51 });
});

test('a level range reads every level the game master has a CP multiplier for', () => {
  const { cpm } = siteGameMaster();

  // Each of them is one a level range spells, which a step finer than a half would fail.
  for (const [level] of cpm) {
    expect(levelRange(`${level}`)).toEqual({ from: level, to: level });
  }
});

test('a level range refuses a level the game has not got, and one backwards', () => {
  for (const value of ['0', '0-10', '51.5', '52', '40-52', '..60', '0..']) {
    expect(refusal(levelRange, value)).toBe(`A level runs from 1 to 51, so \`${value}\` is out of range`);
  }

  // A half is `.5`, so a tenth or a `.0` is no level, and `20...30` is no separator either.
  for (const value of ['abc', '.5', '20.3', '20.0', '20.', '20...30', '20.5.5', '40 - 45']) {
    expect(refusal(levelRange, value)).toBe(
      `\`${value}\` is not a level or a range of them, such as \`20.5\` or \`40-\``,
    );
  }

  expect(refusal(levelRange, '35.5-30')).toBe('`35.5-30` runs backwards. Try `30-35.5`');
  expect(refusal(levelRange, '40..20.5')).toBe('`40..20.5` runs backwards. Try `20.5..40`');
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

testEveryZone('a date stands for its whole year, month or day', () => {
  expect(dateRange('2024')).toEqual({ from: day(2024, 1), before: day(2025, 1) });
  expect(dateRange('2024-06')).toEqual({ from: day(2024, 6), before: day(2024, 7) });
  expect(dateRange('2024-06-15')).toEqual({ from: day(2024, 6, 15), before: day(2024, 6, 16) });

  // The ends of a month and a year roll over into the next.
  expect(dateRange('2024-12')).toEqual({ from: day(2024, 12), before: day(2025, 1) });
  expect(dateRange('2024-06-30')).toEqual({ from: day(2024, 6, 30), before: day(2024, 7, 1) });
  expect(dateRange('2024-02-29')).toEqual({ from: day(2024, 2, 29), before: day(2024, 3, 1) });
});

testEveryZone('a date range is read in every spelling it takes, a partial date covering its span at both ends', () => {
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

testEveryZone('a day the clocks change on runs from its midnight to the next, however long that is', (zone) => {
  // New York's clocks go back on 1 November 2026 and Sydney's forward on 4 October, so those days are 25 and 23 hours
  // long there and 24 everywhere else.
  const back = (zone === 'America/New_York' ? 25 : 24) * HOUR;
  const forward = (zone === 'Australia/Sydney' ? 23 : 24) * HOUR;

  expect(dateRange('2026-11-01')).toEqual({ from: day(2026, 11, 1), before: day(2026, 11, 1) + back });
  expect(dateRange('2026-10-04')).toEqual({ from: day(2026, 10, 4), before: day(2026, 10, 4) + forward });
});

testEveryZone('a span starting at 1 am, where the clocks skip its midnight, ends at midnight all the same', () => {
  // Cairo's clocks went forward as 24 April 2026 began, and as August 2014 did.
  expect(dateRange('2026-04-24')).toEqual({ from: day(2026, 4, 24), before: day(2026, 4, 25) });
  expect(dateRange('2014-08')).toEqual({ from: day(2014, 8), before: day(2014, 9) });
});

test('a date range separated by `-` is refused with the `..` it wants', () => {
  // `caught` would otherwise have to guess where one date stops and the next starts.
  expect(refusal(dateRange, '2024-06-01-2024-06-30')).toBe(
    'A date range takes `..` between its dates, as in `2024-06-01..2024-06-30`',
  );
  expect(refusal(dateRange, '2024-2025')).toBe('A date range takes `..` between its dates, as in `2024..2025`');
  expect(refusal(dateRange, '2024-06-2025')).toBe('A date range takes `..` between its dates, as in `2024-06..2025`');
});

testEveryZone('a date range that runs backwards is refused', () => {
  expect(refusal(dateRange, '2024-07..2024-06')).toBe('`2024-07..2024-06` runs backwards. Try `2024-06..2024-07`');
  expect(refusal(dateRange, '2025..2024-12-31')).toBe('`2025..2024-12-31` runs backwards. Try `2024-12-31..2025`');
});

testEveryZone('a date that is not in the calendar is refused rather than rolled over', () => {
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

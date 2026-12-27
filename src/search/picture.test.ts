/** Where the results picture puts each card, and that however many it holds it can be drawn and read. */

import { expect, test } from 'vitest';

import { GRIDS, layOut, MOST_CARDS, SIZES, wrapped, type PictureCard } from './picture.js';

/** Seven to a letter, about what the picture's font takes at 13 pixels. */
const widthOf = (line: string) => line.length * 7;

const card = (name = 'Pikachu', extra = ''): PictureCard => ({
  number: 'CP 500',
  name,
  extra,
  marks: [],
  lucky: false,
  clouds: false,
  sprite: null,
  art: null,
});

const laidOut = (cards: PictureCard[], title = '5 Pokémon', columns?: number) =>
  layOut(title, cards, { title: widthOf, name: widthOf, extra: widthOf }, columns);

test('text runs on to more lines rather than being cut short, a word too long for one having it to itself', () => {
  expect(wrapped('Zacian (Hero of Many Battles)', 120, widthOf)).toEqual(['Zacian (Hero of', 'Many Battles)']);
  expect(wrapped('a Supercalifragilistic one', 70, widthOf)).toEqual(['a', 'Supercalifragilistic', 'one']);
  expect(wrapped('', 120, widthOf)).toEqual([]);
});

test('the cards go in the results’ order, each row as tall as its tallest card and clear of the next', () => {
  const cards = ['Zacian (Hero of Many Battles)', 'Mew', 'Eevee', 'Ditto', 'Abra'].map((name) => card(name));
  const { placed, height } = laidOut(cards);
  const { card: across, gap } = SIZES;
  const [first, second, third, fourth] = placed;

  expect(placed.map((one) => one.card)).toEqual(cards);
  expect([first, second, third].map((one) => one?.y)).toEqual(Array(3).fill(first?.y));
  expect(second?.height).toBe(first?.height);
  expect(second?.x).toBe((first?.x ?? 0) + across + gap);
  expect(fourth).toMatchObject({ x: first?.x, y: (first?.y ?? 0) + (first?.height ?? 0) + gap });
  expect(fourth?.height).toBeLessThan(first?.height ?? 0);
  expect(height).toBe((fourth?.y ?? 0) + (fourth?.height ?? 0) + SIZES.margin);
});

test('a picture without numbers closes up their line, and keeps each Pokémon on its card', () => {
  const cards = Array.from({ length: 9 }, () => card());
  const numbered = laidOut(cards);
  const bare = laidOut(cards.map((one) => ({ ...one, number: '' })));

  expect(bare.height).toBeLessThan(numbered.height);

  for (const { y, stageY } of [...numbered.placed, ...bare.placed]) {
    expect(stageY + SIZES.stage - SIZES.sprite).toBeGreaterThanOrEqual(y);
  }
});

test('a title too long for one line runs on to more, and the cards make way for it', () => {
  const short = laidOut([card()]);
  const long = laidOut([card()], 'Everything I can trade with you from far away before the season ends');

  expect(short.heading).toEqual(['5 Pokémon']);
  expect(long.heading).toEqual(['Everything I can trade with you from far away', 'before the season ends']);
  expect((long.placed[0]?.y ?? 0) - (short.placed[0]?.y ?? 0)).toBe(SIZES.titleLine);
  expect(long.height - short.height).toBe(SIZES.titleLine);
});

test('a picture held to so many cards is about the shape of a Google Pixel’s screen', () => {
  for (const { columns, rows } of GRIDS) {
    const { placed, width, height } = laidOut(
      Array.from({ length: columns * rows }, () => card('Pikachu', 'Shiny')),
      '321 Pokémon · 274 groups',
      columns,
    );

    expect(new Set(placed.map(({ x }) => x)).size).toBe(columns);
    expect(Math.abs(height / width / (20 / 9) - 1)).toBeLessThan(0.1);
  }
});

test('a few cards are drawn sharp', () => {
  expect(laidOut([card()]).scale).toBe(2);
});

test('as many cards as it holds fit a canvas on an iPhone with names that can be read', () => {
  const cards = Array.from({ length: MOST_CARDS }, () => card('Pikachu', 'GO Fest 2026 Cap Red'));
  const { width, height, scale } = laidOut(cards);

  expect(Math.floor(width * scale) * Math.floor(height * scale)).toBeLessThanOrEqual(4096 * 4096);
  expect(13 * scale).toBeGreaterThan(11.5);
});

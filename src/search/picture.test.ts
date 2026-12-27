/** Where the results picture puts each card, and that however many it holds it can be drawn and read. */

import { expect, test } from 'vitest';

import { layOut, MOST_CARDS, SIZES, SPACINGS, wrapped, type PictureCard } from './picture.js';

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

const laidOut = (cards: PictureCard[], { title = '5 Pokémon', spacing = SPACINGS.Normal } = {}) =>
  layOut(title, cards, spacing, { title: widthOf, name: widthOf, extra: widthOf });

test('text runs on to more lines rather than being cut short, a word too long for one having it to itself', () => {
  expect(wrapped('Zacian (Hero of Many Battles)', 120, widthOf)).toEqual(['Zacian (Hero of', 'Many Battles)']);
  expect(wrapped('a Supercalifragilistic one', 70, widthOf)).toEqual(['a', 'Supercalifragilistic', 'one']);
  expect(wrapped('', 120, widthOf)).toEqual([]);
});

test('the cards go in the results’ order, each row as tall as its tallest card and clear of the next', () => {
  const cards = ['Zacian (Hero of Many Battles)', 'Mew', 'Eevee', 'Ditto', 'Abra'].map((name) => card(name));
  const { placed, height } = laidOut(cards);
  const { card: across, gap } = SPACINGS.Normal;
  const [first, second, third, fourth] = placed;

  expect(placed.map((one) => one.card)).toEqual(cards);
  expect([first, second, third].map((one) => one?.y)).toEqual(Array(3).fill(first?.y));
  expect(second?.height).toBe(first?.height);
  expect(second?.x).toBe((first?.x ?? 0) + across + gap);
  expect(fourth).toMatchObject({ x: first?.x, y: (first?.y ?? 0) + (first?.height ?? 0) + gap });
  expect(fourth?.height).toBeLessThan(first?.height ?? 0);
  expect(height).toBe((fourth?.y ?? 0) + (fourth?.height ?? 0) + SIZES.margin);
});

test('a picture without numbers closes up their line but for a wide one, and keeps each Pokémon on its card', () => {
  const cards = Array.from({ length: 9 }, () => card());

  const saved = Object.values(SPACINGS).map((spacing) => {
    const numbered = laidOut(cards, { spacing });

    const bare = laidOut(
      cards.map((one) => ({ ...one, number: '' })),
      { spacing },
    );

    for (const { y, stageY } of [...numbered.placed, ...bare.placed]) {
      expect(stageY + spacing.stage - SIZES.sprite).toBeGreaterThanOrEqual(y);
    }

    return numbered.height - bare.height;
  });

  expect(saved).toEqual([0, expect.any(Number), expect.any(Number)]);
  expect(Math.min(...saved.slice(1))).toBeGreaterThan(0);
});

test('a title too long for one line runs on to more, and the cards make way for it', () => {
  const short = laidOut([card()]);
  const long = laidOut([card()], { title: 'Everything I can trade with you from far away before the season ends' });

  expect(short.heading).toEqual(['5 Pokémon']);
  expect(long.heading).toEqual(['Everything I can trade with you from far away', 'before the season ends']);
  expect((long.placed[0]?.y ?? 0) - (short.placed[0]?.y ?? 0)).toBe(SIZES.titleLine);
  expect(long.height - short.height).toBe(SIZES.titleLine);
});

test('a few cards are drawn sharp', () => {
  expect(laidOut([card()]).scale).toBe(2);
});

test('as many cards as it holds fit a canvas on an iPhone with names that can be read, larger the closer they are', () => {
  const cards = Array.from({ length: MOST_CARDS }, () => card('Pikachu', 'GO Fest 2026 Cap Red'));

  const [wide = 0, normal = 0, tight = 0] = Object.values(SPACINGS).map((spacing) => {
    const { width, height, scale } = laidOut(cards, { spacing });

    expect(Math.floor(width * scale) * Math.floor(height * scale)).toBeLessThanOrEqual(4096 * 4096);

    return 13 * scale;
  });

  expect(wide).toBeGreaterThan(9.5);
  expect(normal).toBeGreaterThan(wide);
  expect(tight).toBeGreaterThan(normal);
});

import { expect, test } from 'vitest';

import { fitName } from './fit-name.mts';

test("a name is cut at the last word inside the game's 12 characters, and only cut mid-word where it must be", () => {
  expect(fitName('Legacy moves')).toBe('Legacy moves');
  expect(fitName('Special moves')).toBe('Special');
  expect(fitName('Legacy moves too')).toBe('Legacy moves');
  expect(fitName('Unbreakablestring')).toBe('Unbreakables');

  // The game's name box drops emoji, and keeps every other character it was sent.
  expect(fitName('Fire 🔥 types')).toBe('Fire types');
  expect(fitName('Nido♀🎉🎉🎉🎉')).toBe('Nido♀');
  expect(fitName('★ flabébé 👩‍🚀')).toBe('★ flabébé');
  expect(fitName('🏳️‍🌈')).toBe('');
});

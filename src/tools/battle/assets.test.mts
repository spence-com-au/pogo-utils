/**
 * The type icons read through a `Download`.
 */

import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import type { Download } from '../../core/fetch-ok.mts';
import { typeIcons } from './assets.mts';
import { DATA } from '../../testing/game-master.mts';

test('each type is read off its icon, and one whose icon cannot be had is left out and said why', async () => {
  const warn = vi.fn();

  const download: Download = async (file, url, decode) => {
    if (file.includes('FAIRY')) {
      throw new Error(`${url}: 404 Not Found`);
    }

    return decode(readFileSync(new URL(`fixtures/types/${file}`, import.meta.url)));
  };

  const icons = await typeIcons(DATA, download, warn);

  expect(Object.keys(icons).sort()).toStrictEqual(DATA.types.filter((type) => type !== 'Fairy').sort());
  expect(icons.Water?.width).toBeGreaterThan(0);
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/^ {2}Could not load the type icons for Fairy, .*FAIRY\.png: 404 Not Found$/),
  );
});

test('type icons that cannot be had are said once for them all', async () => {
  const warn = vi.fn();
  const download: Download = (_file, url) => Promise.reject(new Error(`${url}: Failed to fetch`));

  expect(await typeIcons(DATA, download, warn)).toStrictEqual({});
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/^ {2}Could not load the type icons, .*: Failed to fetch$/),
  );
});

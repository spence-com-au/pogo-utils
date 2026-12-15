/**
 * The demo phone driven as the pages drive it — through a `Device`, over the files the site publishes for it — so what
 * passes here is what a reader with no phone sees: a made-up export the Search page judges and the Pokédex marks owned
 * species against.
 */

import { DEMO_STATS } from '../../generated.ts';
import { Device } from '../../core/adb.mts';
import { demoTransport } from '../../core/demo.mts';
import { readExport } from './pgstats.mts';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const ROOT = new URL('../../../', import.meta.url);

const read = (path: string) => Promise.resolve(new Uint8Array(readFileSync(new URL(path, ROOT))));

test("a read of PGSharp's export answers the made-up snapshot the Pokédex marks against", async () => {
  const device = new Device(demoTransport(read));

  expect(await readExport(device)).toBe(readFileSync(new URL(DEMO_STATS, ROOT), 'utf8'));
});

test('a screenshot is refused, the demo phone having no screen to show', async () => {
  await expect(new Device(demoTransport(read)).screenshot()).rejects.toThrow('no screen to show');
});

test('asked what it is, it answers as the Pixel 8 Pro its recordings were taken on', async () => {
  expect(await new Device(demoTransport(read)).about()).toStrictEqual({
    maker: 'Google',
    model: 'Pixel 8 Pro',
    android: '17',

    // Its 1344 × 2992 at the display size it was scaled to, which is the one `wm size` lists last.
    screen: [1008, 2244],
    battery: 76,
  });
});

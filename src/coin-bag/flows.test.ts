import { expect, test } from 'vitest';

import { FakeGame } from './fake-game.js';
import { exchange, pair, readDevice, type Characteristic, type Peripheral } from './flows.js';

const APPLICATION_ID = '11111111-2222-3333-4444-555555555555+titan';

test('readDevice reports the player name and mode', async () => {
  const device = await readDevice(new FakeGame({ playerName: 'Brock', mode: 0x00 }));

  expect(device).toEqual({ playerName: 'Brock', mode: 0x00 });
});

test('readDevice refuses a device whose protocol byte is not 0x01', async () => {
  const wrong: Pick<Peripheral, 'read'> = { read: () => Promise.resolve(Uint8Array.of(0x02)) };

  await expect(readDevice(wrong as Peripheral)).rejects.toThrow(/pairing protocol/);
});

test('pairing writes the padded application id and nothing else', async () => {
  const game = new FakeGame({ mode: 0x00 });

  await pair(game, APPLICATION_ID);

  const written = game.writes.get('applicationId') ?? [];
  expect(written).toHaveLength(1);

  const value = written[0] ?? new Uint8Array();
  expect(value).toHaveLength(69);
  expect(new TextDecoder().decode(value).replace(/\0+$/, '')).toBe(APPLICATION_ID);
  expect([...game.writes.keys()]).toEqual(['applicationId']);
});

test('an exchange the game finalizes on DATA is confirmed with its pattern', async () => {
  const game = new FakeGame({ pattern: 15n, finalizeOn: 'data' });

  const result = await exchange(game, APPLICATION_ID, 1000);

  expect(result).toEqual({ confirmed: true, pattern: 15n });
  expect(game.writes.get('finalNonce')).toHaveLength(1);
});

test('an exchange the game finalizes on STAGE is confirmed too', async () => {
  const game = new FakeGame({ pattern: 3n, finalizeOn: 'stage' });

  const result = await exchange(game, APPLICATION_ID, 1000);

  expect(result).toEqual({ confirmed: true, pattern: 3n });
});

test('an exchange the game never finalizes is unconfirmed, with no final nonce written', async () => {
  const game = new FakeGame({ finalizeOn: 'none' });

  const result = await exchange(game, APPLICATION_ID, 20);

  expect(result).toEqual({ confirmed: false });
  expect(game.writes.has('finalNonce')).toBe(false);
});

test('a finalize that echoes the wrong nonce throws, and the final nonce is not written', async () => {
  const game = new FakeGame({ finalizeOn: 'data', badFinalize: true });

  await expect(exchange(game, APPLICATION_ID, 1000)).rejects.toThrow(/different application id or nonce/);
  expect(game.writes.has('finalNonce')).toBe(false);
});

test('an exchange writes the terminated initial nonce and the bare final nonce', async () => {
  const game = new FakeGame({ finalizeOn: 'data' });

  await exchange(game, APPLICATION_ID, 1000);

  const initialNonce = game.writes.get('initialNonce')?.[0] ?? new Uint8Array();
  const finalNonce = game.writes.get('finalNonce')?.[0] ?? new Uint8Array();

  // The initial nonce is NUL-terminated; the final nonce is the same bytes without it.
  expect(initialNonce[initialNonce.length - 1]).toBe(0);
  expect([...finalNonce]).toEqual([...initialNonce.slice(0, -1)]);
  expect(game.writes.get('complete')).toHaveLength(1);
});

test('a write to a characteristic is recorded under its own name', async () => {
  const game = new FakeGame({ mode: 0x00 });

  await pair(game, APPLICATION_ID);

  const names: Characteristic[] = [...game.writes.keys()];
  expect(names).toContain('applicationId');
});

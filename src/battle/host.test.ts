/**
 * What the battle's Worker hands `run` of the party named, `run` itself stood in for: what one run was told to keep is
 * what the next on that phone knows, out of the database the phone's stay-awake setting is kept in too.
 */

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { fixture } from '../testing/fixture.mts';
import { DATA } from '../testing/game-master.mts';
import { type Mode } from '../tools/battle/menus.mts';
import { type Remembered } from '../tools/battle/party-memory.mts';
import { run } from '../tools/battle/run.mts';
import { host, type Port } from './host.js';
import { type Command, type Message } from './protocol.js';
import { FakeChunk, FakeDecoder, fakeConnection } from './test-phone.js';

vi.mock('../tools/battle/run.mts', () => ({ run: vi.fn() }));

const H264 = fixture(new URL('../tools/battle/fixtures/charge.h264', import.meta.url));

const PARTY: Remembered = [
  {
    species: 'Metagross',
    cp: 2500,
    card: { species: 'Metagross', cp: 2500, moves: { fast: 'Bullet Punch', charged: ['Meteor Mash', 'Earthquake'] } },
  },
  null,
  null,
];

beforeEach(() => {
  vi.stubGlobal('VideoDecoder', FakeDecoder);
  vi.stubGlobal('EncodedVideoChunk', FakeChunk);
  vi.stubGlobal('indexedDB', new IDBFactory());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** What a run of `mode` on the phone `serial` names knows of its party, the run ending once it has kept `PARTY`. */
async function knew(mode: Mode, serial = 'pixel') {
  let known: Remembered | undefined;

  vi.mocked(run).mockImplementationOnce((_phone, { memory }) => {
    known = memory?.known;
    memory?.keep(PARTY);

    return Promise.resolve({ battles: 1, won: 1, lost: 0 });
  });

  await new Promise<void>((resolve, reject) => {
    let command: (event: MessageEvent<Command>) => void = () => {};

    const port: Port = {
      postMessage: (message: Message) => {
        if (message.type === 'stopped') {
          if (message.error === undefined) {
            resolve();
          } else {
            reject(new Error(message.error));
          }
        }
      },
      addEventListener: (_, listener) => (command = listener),
    };

    host(
      port,
      () => Promise.resolve(fakeConnection(serial, H264).connection),
      () => ({ load: () => Promise.resolve(), tsv: () => Promise.resolve(''), terminate: () => Promise.resolve() }),
    );

    const battle = { mode, data: DATA, icons: [], typeIcons: {} };
    const start: Command = { type: 'start', serial, battle, base: 'http://localhost:8000/', pvpoke: new Map() };
    command(new MessageEvent('message', { data: start }));
  });

  return known;
}

test('a run knows what the last one on the phone kept of the party named, unless it is to recheck it', async () => {
  const mode: Mode = { mode: 'gbl', league: 'ultra', party: 'GBL' };

  expect(await knew(mode)).toEqual([]);
  expect(await knew(mode)).toEqual(PARTY);
  expect(await knew(mode, 'other')).toEqual([]);
  expect(await knew({ ...mode, recheck: true })).toEqual([]);
  expect(await knew({ mode: 'gbl', league: 'ultra' })).toBe(undefined);
});

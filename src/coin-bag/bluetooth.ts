/**
 * A `Peripheral` over Web Bluetooth: the one file that touches `navigator.bluetooth`, so the protocol and its flows
 * stay testable without a browser. It connects out to the game — the game being the GATT peripheral and this the
 * central, which is why a page can do it at all — discovers the characteristics once, and serves reads, writes and
 * indications off them.
 *
 * Indications are queued as they arrive so none is lost between the awaits in `flows.ts`: the game can send the
 * finalize indication the instant the completion is written, before the code is back round to wait for it.
 */

import { IndicationQueue, type Characteristic, type Peripheral, type Subscription } from './flows.js';
import { UUIDS } from './protocol.js';

/** Whether this browser has Web Bluetooth at all — false on every iOS browser and on desktop Safari. */
export function bluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && navigator.bluetooth !== undefined;
}

/** The UUID each role is discovered by. */
const CHARACTERISTIC_UUID: Record<Characteristic, string> = {
  protocol: UUIDS.protocol,
  name: UUIDS.name,
  mode: UUIDS.mode,
  applicationId: UUIDS.applicationId,
  initialNonce: UUIDS.initialNonce,
  complete: UUIDS.complete,
  finalNonce: UUIDS.finalNonce,
  data: UUIDS.data,
  stage: UUIDS.stage,
};

function toBytes(value: DataView): Uint8Array {
  return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
}

async function subscribe(characteristic: BluetoothRemoteGATTCharacteristic): Promise<Subscription> {
  function onValue(event: Event) {
    const value = (event.target as BluetoothRemoteGATTCharacteristic).value;

    if (value !== undefined) {
      queue.push(toBytes(value));
    }
  }

  const queue = new IndicationQueue(() => {
    characteristic.removeEventListener('characteristicvaluechanged', onValue);
    void characteristic.stopNotifications().catch(() => {});
  });

  // Listen before enabling, so an indication between the two is queued rather than dropped.
  characteristic.addEventListener('characteristicvaluechanged', onValue);
  await characteristic.startNotifications();

  return queue;
}

/** A live connection to the game, and the way to close it. */
export interface Connection {
  peripheral: Peripheral;
  playerDeviceName: string;
  disconnect(): void;
}

/**
 * Ask the reader to pick their phone, connect, and discover the service's characteristics. The advertisement service is
 * the filter so the picker lists only a phone currently offering this; the GATT service is listed as optional so it may
 * be used once connected.
 */
export async function connect(): Promise<Connection> {
  if (!bluetoothSupported()) {
    throw new Error('This browser does not support Web Bluetooth');
  }

  const device = await navigator.bluetooth.requestDevice({
    filters: [{ services: [UUIDS.advertisement] }],
    optionalServices: [UUIDS.service],
  });

  const gatt = device.gatt;

  if (gatt === undefined) {
    throw new Error('The selected device exposes no GATT server');
  }

  const server = await gatt.connect();

  // Discovery after connecting, so a failure here closes the link the connect opened rather than leaving it dangling.
  let discovered: Map<string, BluetoothRemoteGATTCharacteristic>;

  try {
    const service = await server.getPrimaryService(UUIDS.service);
    discovered = new Map((await service.getCharacteristics()).map((one) => [one.uuid, one]));
  } catch (error) {
    gatt.disconnect();

    throw error;
  }

  function characteristicFor(role: Characteristic): BluetoothRemoteGATTCharacteristic {
    const found = discovered.get(CHARACTERISTIC_UUID[role]);

    if (found === undefined) {
      throw new Error(`The device is missing the ${role} characteristic`);
    }

    return found;
  }

  const peripheral: Peripheral = {
    async read(role) {
      return toBytes(await characteristicFor(role).readValue());
    },

    async write(role, value, response) {
      const characteristic = characteristicFor(role);

      // `Uint8Array.from` for an `ArrayBuffer`-backed view, which is the `BufferSource` the GATT write wants.
      if (response) {
        await characteristic.writeValueWithResponse(Uint8Array.from(value));
      } else {
        await characteristic.writeValueWithoutResponse(Uint8Array.from(value));
      }
    },

    async subscribe(role) {
      return subscribe(characteristicFor(role));
    },
  };

  return {
    peripheral,
    playerDeviceName: device.name ?? 'your phone',
    disconnect: () => device.gatt?.disconnect(),
  };
}

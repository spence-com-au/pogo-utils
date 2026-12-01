/**
 * The in-browser pairing tool: one Connect button that does whatever the game is waiting for. The game sets a mode for
 * the screen the player is on, so this reads it and pairs or receives a postcard to match — one button, because the
 * game decides which.
 *
 * Pairing works here. Receiving a postcard does not, with the key this build carries: the game verifies the signature
 * against the real Switch key, which the project does not ship, so an unconfirmed exchange reads as the expected end
 * rather than a fault, and the note says as much up front. See `placeholder-key.ts`.
 *
 * Where Web Bluetooth is absent — every iOS browser, desktop Safari — the button is replaced by a note naming what the
 * tool needs, since this panel offers nothing else.
 */

import { useState } from 'preact/hooks';

import { said } from '../errors.js';
import { bluetoothSupported, connect } from './bluetooth.js';
import { applicationId } from './identity.js';
import { exchange, MODE, pair, readDevice } from './flows.js';
import { PLACEHOLDER_KEY } from './placeholder-key.js';

/** Each wait for an indication, long enough for a slow phone and short enough not to hang on one that never answers. */
const TIMEOUT_MS = 15_000;

interface Status {
  message: string;
  kind: 'ok' | 'err';
}

export function CoinBagConnect() {
  const [supported] = useState(bluetoothSupported);
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    setStatus(null);

    let connection;

    try {
      connection = await connect();
      const device = await readDevice(connection.peripheral);
      const id = applicationId();

      if (device.mode === MODE.pair) {
        await pair(connection.peripheral, id);
        setStatus({
          message: `Paired with ${device.playerName}. Send a postcard to Nintendo Switch in-game, then Connect again.`,
          kind: 'ok',
        });
      } else if (device.mode === MODE.exchange) {
        const result = await exchange(connection.peripheral, id, PLACEHOLDER_KEY, TIMEOUT_MS);
        setStatus(
          result.confirmed
            ? { message: `Postcard received from ${device.playerName}.`, kind: 'ok' }
            : {
                message: 'Sent, but the game did not confirm it. Only a real Switch can sign a postcard it accepts.',
                kind: 'err',
              },
        );
      } else {
        throw new Error(`The game is in an unexpected mode (0x${device.mode.toString(16).padStart(2, '0')})`);
      }
    } catch (e) {
      setStatus({ message: said(e), kind: 'err' });
    } finally {
      connection?.disconnect();
      setBusy(false);
    }
  }

  if (!supported) {
    return <p class="note">This needs Web Bluetooth: use Chrome or Edge on desktop or Android.</p>;
  }

  return (
    <>
      <div class="actions">
        <button class="run" type="button" disabled={busy} onClick={() => void run()}>
          {busy ? 'Connecting…' : 'Connect'}
        </button>
      </div>

      <p class="note">Pairing works here. Receiving a postcard needs a real Switch, so it will not go through.</p>

      {status && <div class={`status ${status.kind}`}>{status.message}</div>}
    </>
  );
}
